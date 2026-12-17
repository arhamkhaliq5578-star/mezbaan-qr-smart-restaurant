-- =====================================================================
-- Mezbaan: order workflow functions (called by the Next.js server via RPC)
-- All writes that touch several tables go through these functions so they
-- run in one transaction and enforce the workflow rules in the database.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Live table status, derived from sessions, orders and waiter calls.
-- Priority: bill requested > needs help > available > waiting for food
--           > eating > ordering.   (Mirrored in src/lib/domain/status.ts)
-- ---------------------------------------------------------------------
create or replace function refresh_table_status(p_table_id uuid) returns table_status
language plpgsql as $$
declare
  v_session uuid;
  v_status  table_status;
begin
  select id into v_session from table_sessions
   where table_id = p_table_id and closed_at is null;

  if exists (select 1 from waiter_calls where table_id = p_table_id and status <> 'resolved' and type = 'bill') then
    v_status := 'bill_requested';
  elsif exists (select 1 from waiter_calls where table_id = p_table_id and status <> 'resolved') then
    v_status := 'needs_help';
  elsif v_session is null then
    v_status := 'available';
  elsif exists (select 1 from orders where session_id = v_session
                  and status in ('awaiting_approval', 'sent_to_kitchen', 'cooking', 'ready')) then
    v_status := 'waiting_for_food';
  elsif exists (select 1 from orders where session_id = v_session and status in ('served', 'paid')) then
    v_status := 'eating';
  else
    v_status := 'ordering';
  end if;

  update dining_tables set status = v_status where id = p_table_id and status is distinct from v_status;
  return v_status;
end $$;

create or replace function trg_refresh_table_status() returns trigger language plpgsql as $$
begin
  perform refresh_table_status(coalesce(new.table_id, old.table_id));
  return null;
end $$;

create trigger trg_orders_table_status after insert or update of status on orders
  for each row execute function trg_refresh_table_status();
create trigger trg_calls_table_status after insert or update of status on waiter_calls
  for each row execute function trg_refresh_table_status();
create trigger trg_sessions_table_status after insert or update of closed_at on table_sessions
  for each row execute function trg_refresh_table_status();

-- ---------------------------------------------------------------------
-- Open (or reuse) the table's current sitting.
-- ---------------------------------------------------------------------
create or replace function open_table_session(p_table_id uuid) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from table_sessions where table_id = p_table_id and closed_at is null;
  if v_id is null then
    begin
      insert into table_sessions (table_id) values (p_table_id) returning id into v_id;
    exception when unique_violation then
      -- Two phones at the same table scanned at the same moment.
      select id into v_id from table_sessions where table_id = p_table_id and closed_at is null;
    end;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Place an order. Prices and stations always come from the menu, never
-- from the client.  p_items: [{"menu_item_id": uuid, "quantity": int, "notes": text}]
-- ---------------------------------------------------------------------
create or replace function place_order(p_table_id uuid, p_items jsonb, p_notes text default null,
                                       p_placed_via_ai boolean default false)
returns uuid language plpgsql as $$
declare
  v_restaurant uuid;
  v_session    uuid;
  v_order      uuid;
  v_number     int;
  v_item       jsonb;
  v_menu       menu_items%rowtype;
  v_qty        int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(p_items) > 40 then
    raise exception 'Too many lines in one order' using errcode = 'check_violation';
  end if;

  select restaurant_id into v_restaurant from dining_tables where id = p_table_id;
  if v_restaurant is null then
    raise exception 'Unknown table' using errcode = 'no_data_found';
  end if;

  v_session := open_table_session(p_table_id);

  -- Serialise order numbering per restaurant.
  perform pg_advisory_xact_lock(hashtext('order_number:' || v_restaurant::text));
  select coalesce(max(order_number), 0) + 1 into v_number from orders where restaurant_id = v_restaurant;

  insert into orders (restaurant_id, table_id, session_id, order_number, notes, placed_via_ai)
  values (v_restaurant, p_table_id, v_session, v_number, nullif(trim(p_notes), ''), p_placed_via_ai)
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_menu from menu_items
     where id = (v_item->>'menu_item_id')::uuid and restaurant_id = v_restaurant;
    if not found then
      raise exception 'Menu item % not found', v_item->>'menu_item_id' using errcode = 'no_data_found';
    end if;
    if not v_menu.is_available then
      raise exception '% is sold out', v_menu.name using errcode = 'check_violation';
    end if;
    v_qty := coalesce((v_item->>'quantity')::int, 1);

    insert into order_items (order_id, menu_item_id, station_id, name_snapshot, unit_price, quantity, notes)
    values (v_order, v_menu.id, v_menu.station_id, v_menu.name, v_menu.price, v_qty,
            nullif(trim(v_item->>'notes'), ''));
  end loop;

  return v_order;
end $$;

-- ---------------------------------------------------------------------
-- Staff approval: the only way an order reaches the kitchen.
-- ---------------------------------------------------------------------
create or replace function approve_order(p_order_id uuid, p_staff_id uuid default null,
                                         p_eta_minutes int default null)
returns void language plpgsql as $$
begin
  update orders set status = 'sent_to_kitchen', approved_by = p_staff_id, approved_at = now(),
                    eta_at = case when p_eta_minutes is null then null
                                  else now() + make_interval(mins => p_eta_minutes) end
   where id = p_order_id and status = 'awaiting_approval';
  if not found then
    raise exception 'Order is not awaiting approval' using errcode = 'check_violation';
  end if;
end $$;

create or replace function cancel_order(p_order_id uuid) returns void language plpgsql as $$
begin
  update orders set status = 'cancelled'
   where id = p_order_id and status in ('awaiting_approval', 'sent_to_kitchen');
  if not found then
    raise exception 'Only orders that are not cooking yet can be cancelled' using errcode = 'check_violation';
  end if;
  update order_items set status = 'cancelled' where order_id = p_order_id;
end $$;

-- ---------------------------------------------------------------------
-- Kitchen: move one item forward one step  pending > cooking > ready > served
-- ---------------------------------------------------------------------
create or replace function advance_item(p_item_id uuid, p_to item_status) returns void
language plpgsql as $$
declare
  v_from  item_status;
  v_order order_status;
begin
  select oi.status, o.status into v_from, v_order
    from order_items oi join orders o on o.id = oi.order_id where oi.id = p_item_id for update;
  if v_from is null then
    raise exception 'Unknown order item' using errcode = 'no_data_found';
  end if;
  if v_order in ('awaiting_approval', 'cancelled', 'paid') then
    raise exception 'Order is not in the kitchen' using errcode = 'check_violation';
  end if;
  if not ((v_from = 'pending' and p_to = 'cooking') or
          (v_from = 'cooking' and p_to = 'ready')   or
          (v_from = 'ready'   and p_to = 'served')  or
          (v_from = 'pending' and p_to = 'ready')) then   -- drinks: straight to ready
    raise exception 'Cannot move item from % to %', v_from, p_to using errcode = 'check_violation';
  end if;

  update order_items set
    status     = p_to,
    started_at = case when p_to in ('cooking', 'ready') then coalesce(started_at, now()) else started_at end,
    ready_at   = case when p_to = 'ready'  then now() else ready_at end,
    served_at  = case when p_to = 'served' then now() else served_at end
  where id = p_item_id;
end $$;

-- ---------------------------------------------------------------------
-- Waiter calls
-- ---------------------------------------------------------------------
create or replace function create_waiter_call(p_table_id uuid, p_type waiter_call_type, p_note text default null)
returns uuid language plpgsql as $$
declare v_id uuid; v_restaurant uuid; v_session uuid;
begin
  select restaurant_id into v_restaurant from dining_tables where id = p_table_id;
  if v_restaurant is null then
    raise exception 'Unknown table' using errcode = 'no_data_found';
  end if;
  -- One open call of each type per table: repeat taps don't spam staff.
  select id into v_id from waiter_calls
   where table_id = p_table_id and type = p_type and status <> 'resolved';
  if v_id is not null then
    return v_id;
  end if;
  v_session := open_table_session(p_table_id);
  insert into waiter_calls (restaurant_id, table_id, session_id, type, note)
  values (v_restaurant, p_table_id, v_session, p_type, nullif(trim(p_note), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function update_waiter_call(p_call_id uuid, p_status waiter_call_status, p_staff_id uuid default null)
returns void language plpgsql as $$
begin
  if p_status = 'acknowledged' then
    update waiter_calls set status = 'acknowledged', acknowledged_at = now(), acknowledged_by = p_staff_id
     where id = p_call_id and status = 'open';
  elsif p_status = 'resolved' then
    update waiter_calls set status = 'resolved', resolved_at = now(),
                            acknowledged_at = coalesce(acknowledged_at, now()),
                            acknowledged_by = coalesce(acknowledged_by, p_staff_id)
     where id = p_call_id and status <> 'resolved';
  else
    raise exception 'Invalid waiter call status' using errcode = 'check_violation';
  end if;
  if not found then
    raise exception 'Waiter call already handled' using errcode = 'check_violation';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Clear the table once guests leave.
-- ---------------------------------------------------------------------
create or replace function close_table_session(p_table_id uuid) returns void language plpgsql as $$
begin
  update waiter_calls set status = 'resolved', resolved_at = now(),
                          acknowledged_at = coalesce(acknowledged_at, now())
   where table_id = p_table_id and status <> 'resolved';
  update table_sessions set closed_at = now() where table_id = p_table_id and closed_at is null;
end $$;
