-- =====================================================================
-- Mezbaan Phase 3: online payments (JazzCash, Easypaisa, cards)
-- Builds on the Phase 1 `payments` table. Each restaurant brings its own
-- gateway merchant account; credentials are stored encrypted by the app.
-- Run after 0004. Safe to run once on an existing database.
-- =====================================================================

-- New enum values are only used inside function bodies and by the app,
-- so this file can run in a single transaction.
alter type payment_method add value if not exists 'jazzcash_wallet';
alter type payment_method add value if not exists 'easypaisa_wallet';
alter type payment_status add value if not exists 'paid';
alter type payment_status add value if not exists 'cancelled';
alter type payment_status add value if not exists 'expired';

-- ---------------------------------------------------------------------
-- Owner settings: Pay at counter vs online, which methods, card route
-- (feature_online_payments from 0004 is the master switch)
-- ---------------------------------------------------------------------
alter table restaurant_settings
  add column if not exists pay_at_counter  boolean not null default true,
  add column if not exists payment_methods text[]  not null default '{jazzcash_wallet,easypaisa_wallet,card}'
    check (payment_methods <@ array['jazzcash_wallet', 'easypaisa_wallet', 'card']::text[]),
  add column if not exists card_gateway    text    not null default 'jazzcash'
    check (card_gateway in ('jazzcash', 'easypaisa'));

-- ---------------------------------------------------------------------
-- Per-restaurant gateway credentials (encrypted JSON, never sent to browsers)
-- ---------------------------------------------------------------------
create table if not exists restaurant_payment_accounts (
  restaurant_id   uuid not null references restaurants(id) on delete cascade,
  gateway         text not null check (gateway in ('jazzcash', 'easypaisa')),
  mode            text not null default 'sandbox' check (mode in ('sandbox', 'live')),
  credentials_enc text not null check (char_length(credentials_enc) <= 4000),
  updated_at      timestamptz not null default now(),
  primary key (restaurant_id, gateway)
);

-- ---------------------------------------------------------------------
-- Payments: extend the Phase 1 table
-- ---------------------------------------------------------------------
alter table payments
  add column if not exists table_id       uuid references dining_tables(id) on delete set null,
  add column if not exists merchant_ref   text,
  add column if not exists order_ids      uuid[] not null default '{}',
  add column if not exists gateway_mode   text check (gateway_mode in ('sandbox', 'live', 'demo')),
  add column if not exists failure_reason text check (char_length(failure_reason) <= 300),
  add column if not exists updated_at     timestamptz not null default now();
create unique index if not exists uq_payments_merchant_ref on payments(merchant_ref) where merchant_ref is not null;
create index if not exists idx_payments_restaurant on payments(restaurant_id, created_at desc);

-- Each order carries its own payment state so guests and staff see it per order.
alter table orders
  add column if not exists payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'pending', 'paid'));

-- Raw callbacks/webhooks, for audit and to ignore repeats.
create table if not exists payment_events (
  id            bigint generated always as identity primary key,
  gateway       text not null,
  event_key     text not null,
  merchant_ref  text,
  signature_ok  boolean not null default false,
  payload       jsonb not null default '{}'::jsonb,
  received_at   timestamptz not null default now(),
  unique (gateway, event_key)
);

-- ---------------------------------------------------------------------
-- start_payment: bill = approved, unpaid orders of the open sitting.
-- Locks those orders as 'pending' so two phones can't pay the same bill.
-- A newer attempt cancels an older unfinished one.
-- ---------------------------------------------------------------------
create or replace function start_payment(
  p_table_id uuid, p_method text, p_gateway text, p_mode text, p_ref text
) returns payments language plpgsql as $$
declare
  v_session uuid;
  v_restaurant uuid;
  v_orders uuid[];
  v_amount numeric(10,2);
  v_row payments;
begin
  select s.id, t.restaurant_id into v_session, v_restaurant
    from table_sessions s join dining_tables t on t.id = s.table_id
   where s.table_id = p_table_id and s.closed_at is null
   for update of s;
  if v_session is null then
    raise exception 'This table has no open bill' using errcode = 'P0002';
  end if;

  -- Release earlier unfinished attempts for this sitting.
  update orders o set payment_status = 'unpaid'
    from payments p
   where p.session_id = v_session and p.status = 'pending'
     and o.id = any(p.order_ids) and o.payment_status = 'pending';
  update payments set status = 'cancelled', failure_reason = 'Replaced by a newer attempt', updated_at = now()
   where session_id = v_session and status = 'pending';

  select array_agg(id order by order_number), coalesce(sum(total), 0) into v_orders, v_amount
    from orders
   where session_id = v_session and payment_status = 'unpaid'
     and status not in ('awaiting_approval', 'cancelled');
  if v_amount <= 0 then
    raise exception 'Nothing to pay yet. Orders can be paid once staff approve them.' using errcode = '23514';
  end if;

  update orders set payment_status = 'pending' where id = any(v_orders);
  insert into payments (restaurant_id, session_id, table_id, method, status, amount, provider, merchant_ref, order_ids, gateway_mode)
  values (v_restaurant, v_session, p_table_id, p_method::payment_method, 'pending', v_amount, p_gateway, p_ref, v_orders, p_mode)
  returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- settle_payment: the only way a payment changes state. Idempotent.
-- 'paid' always wins (the money was taken), but the amount must match.
-- ---------------------------------------------------------------------
create or replace function settle_payment(
  p_ref text, p_status text, p_gateway_txn text, p_amount numeric, p_reason text
) returns jsonb language plpgsql as $$
declare
  v payments;
  v_changed boolean := false;
begin
  select * into v from payments where merchant_ref = p_ref for update;
  if v.id is null then
    raise exception 'Unknown payment' using errcode = 'P0002';
  end if;
  if p_status not in ('paid', 'failed', 'cancelled', 'expired', 'pending') then
    raise exception 'Bad payment status %', p_status using errcode = '22023';
  end if;

  if v.status::text = 'paid' or p_status = 'pending' then
    return jsonb_build_object('id', v.id, 'changed', false);
  end if;

  if p_status = 'paid' then
    if p_amount is not null and round(p_amount, 2) <> v.amount then
      update payments set status = 'failed', updated_at = now(), provider_ref = coalesce(p_gateway_txn, provider_ref),
             failure_reason = format('Amount mismatch: gateway %s, bill %s. Check before refunding.', p_amount, v.amount)
       where id = v.id;
      update orders set payment_status = 'unpaid' where id = any(v.order_ids) and payment_status = 'pending';
      return jsonb_build_object('id', v.id, 'changed', true);
    end if;
    update payments set status = 'paid', captured_at = now(), updated_at = now(),
           provider_ref = coalesce(p_gateway_txn, provider_ref),
           failure_reason = case when exists (
             select 1 from orders where id = any(v.order_ids) and payment_status = 'paid'
           ) then 'Some orders were already paid by another payment. Refund the difference.' end
     where id = v.id;
    update orders set payment_status = 'paid' where id = any(v.order_ids);
    v_changed := true;
  elsif v.status::text = 'pending' then
    update payments set status = p_status::payment_status, updated_at = now(),
           provider_ref = coalesce(p_gateway_txn, provider_ref), failure_reason = left(p_reason, 300)
     where id = v.id;
    update orders set payment_status = 'unpaid' where id = any(v.order_ids) and payment_status = 'pending';
    v_changed := true;
  end if;
  return jsonb_build_object('id', v.id, 'changed', v_changed);
end $$;

-- ---------------------------------------------------------------------
-- Security: same model as before (server-only access)
-- ---------------------------------------------------------------------
alter table restaurant_payment_accounts enable row level security;
alter table payment_events              enable row level security;
revoke all on restaurant_payment_accounts, payment_events from anon, authenticated;
revoke execute on function start_payment(uuid, text, text, text, text), settle_payment(text, text, text, numeric, text)
  from public, anon, authenticated;
grant execute on function start_payment(uuid, text, text, text, text), settle_payment(text, text, text, numeric, text)
  to service_role;
