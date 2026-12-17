-- =====================================================================
-- Mezbaan Smart QR Restaurant System: core schema
-- Target: PostgreSQL 15+ (Supabase). Portable: no Supabase-only objects
-- in this file. Row Level Security and Realtime live in 0002.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type table_status as enum (
  'available', 'ordering', 'waiting_for_food', 'eating', 'needs_help', 'bill_requested'
);
create type order_status as enum (
  'awaiting_approval', 'sent_to_kitchen', 'cooking', 'ready', 'served', 'paid', 'cancelled'
);
create type item_status as enum ('pending', 'cooking', 'ready', 'served', 'cancelled');
create type waiter_call_type as enum ('water', 'cutlery', 'napkins', 'bill', 'help');
create type waiter_call_status as enum ('open', 'acknowledged', 'resolved');
create type payment_method as enum ('cash', 'card', 'apple_pay', 'google_pay', 'bank_transfer', 'raast_qr');
create type payment_status as enum ('pending', 'authorized', 'captured', 'failed', 'refunded');
create type split_mode as enum ('none', 'equal', 'by_item');
create type staff_role as enum ('owner', 'manager', 'waiter', 'chef', 'cashier');
create type game_status as enum ('lobby', 'live', 'finished');
create type loyalty_reason as enum ('order', 'game_win', 'review', 'redeem', 'adjustment');
create type spice_level as enum ('none', 'mild', 'medium', 'hot', 'extra_hot');

-- ---------------------------------------------------------------------
-- Shared trigger: keep updated_at fresh
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Restaurant, staff, tables
-- ---------------------------------------------------------------------
create table restaurants (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  slug          text not null unique check (slug ~ '^[a-z0-9-]+$'),
  currency      char(3) not null default 'PKR',
  tax_rate      numeric(5,4) not null default 0.16 check (tax_rate between 0 and 1),
  service_rate  numeric(5,4) not null default 0.00 check (service_rate between 0 and 1),
  wifi_ssid     text,
  wifi_password text,
  timezone      text not null default 'Asia/Karachi',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table staff (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  auth_user_id  uuid unique,                -- Supabase auth.users.id
  full_name     text not null,
  role          staff_role not null,
  phone         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

create table dining_tables (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  number        int  not null check (number > 0),
  label         text,
  seats         int  not null default 4 check (seats between 1 and 30),
  zone          text not null default 'Main Hall',
  pos_x         int  not null default 0,     -- floor-map grid position
  pos_y         int  not null default 0,
  shape         text not null default 'square' check (shape in ('square', 'round', 'booth')),
  qr_token      text not null unique default encode(gen_random_bytes(12), 'hex'),
  status        table_status not null default 'available',
  assigned_staff_id uuid references staff(id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (restaurant_id, number)
);
create trigger trg_tables_updated before update on dining_tables
  for each row execute function set_updated_at();

-- A sitting: from first scan until the bill is paid.
create table table_sessions (
  id            uuid primary key default gen_random_uuid(),
  table_id      uuid not null references dining_tables(id) on delete cascade,
  party_size    int check (party_size between 1 and 30),
  guest_email   text check (guest_email is null or guest_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  guest_phone   text,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  check (closed_at is null or closed_at >= opened_at)
);
-- Only one open session per table.
create unique index uq_open_session_per_table on table_sessions(table_id) where closed_at is null;

-- ---------------------------------------------------------------------
-- Kitchen stations & menu
-- ---------------------------------------------------------------------
create table kitchen_stations (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  code          text not null check (code ~ '^[a-z_]+$'),   -- tandoor, curry, grill, drinks
  name          text not null,
  parallel_capacity int not null default 4 check (parallel_capacity > 0),
  color         text not null default '#f59e0b',
  unique (restaurant_id, code)
);

create table menu_categories (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  name          text not null,
  name_ur       text,
  sort_order    int  not null default 0,
  unique (restaurant_id, name)
);

create table menu_items (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  category_id   uuid not null references menu_categories(id) on delete restrict,
  station_id    uuid not null references kitchen_stations(id) on delete restrict,
  name          text not null,
  name_ur       text,
  description   text not null default '',
  image_url     text,
  price         numeric(10,2) not null check (price >= 0),
  portion       text,                               -- "Serves 2", "Half kg"
  serves        int not null default 1 check (serves > 0),
  spice         spice_level not null default 'none',
  allergens     text[] not null default '{}'
                check (allergens <@ array['gluten','dairy','nuts','peanuts','egg','soy','fish','shellfish','sesame','mustard']::text[]),
  dietary_tags  text[] not null default '{}'
                check (dietary_tags <@ array['vegetarian','vegan','halal','gluten_free','high_protein','kids']::text[]),
  prep_minutes  int not null default 10 check (prep_minutes between 1 and 180),
  is_available  boolean not null default true,
  is_combo      boolean not null default false,
  upsell_tags   text[] not null default '{}',        -- 'drink','bread','dessert'
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (restaurant_id, name)
);
create index idx_menu_items_category on menu_items(category_id) where is_available;
create index idx_menu_items_allergens on menu_items using gin(allergens);
create trigger trg_menu_items_updated before update on menu_items
  for each row execute function set_updated_at();

-- Combo deals: a combo menu_item made of other items.
create table combo_components (
  combo_item_id     uuid not null references menu_items(id) on delete cascade,
  component_item_id uuid not null references menu_items(id) on delete restrict,
  quantity          int  not null default 1 check (quantity > 0),
  primary key (combo_item_id, component_item_id),
  check (combo_item_id <> component_item_id)
);

-- Modifiers ("Extra raita", "Make it boneless", "Spice: hot")
create table modifier_groups (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  name          text not null,
  min_select    int not null default 0 check (min_select >= 0),
  max_select    int not null default 1 check (max_select >= 1),
  check (min_select <= max_select)
);

create table modifiers (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references modifier_groups(id) on delete cascade,
  name          text not null,
  price_delta   numeric(10,2) not null default 0,
  is_available  boolean not null default true,
  unique (group_id, name)
);

create table menu_item_modifier_groups (
  menu_item_id      uuid not null references menu_items(id) on delete cascade,
  modifier_group_id uuid not null references modifier_groups(id) on delete cascade,
  primary key (menu_item_id, modifier_group_id)
);

-- ---------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------
create table orders (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id      uuid not null references dining_tables(id) on delete restrict,
  session_id    uuid not null references table_sessions(id) on delete restrict,
  order_number  int  not null,
  status        order_status not null default 'awaiting_approval',
  notes         text check (char_length(notes) <= 500),
  subtotal      numeric(10,2) not null default 0 check (subtotal >= 0),
  tax           numeric(10,2) not null default 0 check (tax >= 0),
  service_charge numeric(10,2) not null default 0 check (service_charge >= 0),
  discount      numeric(10,2) not null default 0 check (discount >= 0),
  total         numeric(10,2) not null default 0 check (total >= 0),
  eta_at        timestamptz,                          -- AI smart ETA
  approved_by   uuid references staff(id) on delete set null,
  approved_at   timestamptz,
  placed_via_ai boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (restaurant_id, order_number)
);
create index idx_orders_live on orders(restaurant_id, status) where status not in ('paid', 'cancelled');
create index idx_orders_session on orders(session_id);
create trigger trg_orders_updated before update on orders
  for each row execute function set_updated_at();

create table order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references orders(id) on delete cascade,
  menu_item_id  uuid not null references menu_items(id) on delete restrict,
  station_id    uuid not null references kitchen_stations(id) on delete restrict,
  name_snapshot text not null,                         -- menu may change later
  unit_price    numeric(10,2) not null check (unit_price >= 0),
  quantity      int not null check (quantity between 1 and 50),
  line_total    numeric(10,2) generated always as (unit_price * quantity) stored,
  notes         text check (char_length(notes) <= 200),
  status        item_status not null default 'pending',
  started_at    timestamptz,
  ready_at      timestamptz,
  served_at     timestamptz,
  created_at    timestamptz not null default now(),
  check (ready_at is null or started_at is null or ready_at >= started_at)
);
create index idx_order_items_station_queue on order_items(station_id, status) where status in ('pending', 'cooking');
create index idx_order_items_order on order_items(order_id);

create table order_item_modifiers (
  order_item_id uuid not null references order_items(id) on delete cascade,
  modifier_id   uuid not null references modifiers(id) on delete restrict,
  name_snapshot text not null,
  price_delta   numeric(10,2) not null default 0,
  primary key (order_item_id, modifier_id)
);

-- Recalculate order money columns whenever its items change.
create or replace function recalc_order_totals(p_order_id uuid) returns void language plpgsql as $$
declare
  v_sub numeric(10,2);
  v_tax_rate numeric;
  v_svc_rate numeric;
  v_discount numeric(10,2);
begin
  select coalesce(sum(oi.line_total + coalesce(m.mods, 0) * oi.quantity), 0)
    into v_sub
    from order_items oi
    left join lateral (
      select sum(price_delta) as mods from order_item_modifiers where order_item_id = oi.id
    ) m on true
   where oi.order_id = p_order_id and oi.status <> 'cancelled';

  select r.tax_rate, r.service_rate, o.discount
    into v_tax_rate, v_svc_rate, v_discount
    from orders o join restaurants r on r.id = o.restaurant_id
   where o.id = p_order_id;

  update orders set
    subtotal       = v_sub,
    tax            = round(v_sub * v_tax_rate, 2),
    service_charge = round(v_sub * v_svc_rate, 2),
    total          = greatest(0, v_sub + round(v_sub * v_tax_rate, 2) + round(v_sub * v_svc_rate, 2) - v_discount)
  where id = p_order_id;
end $$;

create or replace function trg_order_items_recalc() returns trigger language plpgsql as $$
begin
  perform recalc_order_totals(coalesce(new.order_id, old.order_id));
  return null;
end $$;
create trigger trg_order_items_totals after insert or update or delete on order_items
  for each row execute function trg_order_items_recalc();

-- Roll item statuses up into the order status (cooking/ready/served).
create or replace function trg_order_items_rollup() returns trigger language plpgsql as $$
declare
  v_total int; v_ready int; v_served int; v_cooking int;
  v_status order_status;
begin
  select count(*) filter (where status <> 'cancelled'),
         count(*) filter (where status = 'ready'),
         count(*) filter (where status = 'served'),
         count(*) filter (where status = 'cooking')
    into v_total, v_ready, v_served, v_cooking
    from order_items where order_id = new.order_id;

  select status into v_status from orders where id = new.order_id;
  if v_status in ('awaiting_approval', 'paid', 'cancelled') then
    return null;
  end if;

  if v_total > 0 and v_served = v_total then
    update orders set status = 'served' where id = new.order_id;
  elsif v_total > 0 and v_ready + v_served = v_total then
    update orders set status = 'ready' where id = new.order_id;
  elsif v_cooking > 0 or v_ready > 0 or v_served > 0 then
    update orders set status = 'cooking' where id = new.order_id;
  end if;
  return null;
end $$;
create trigger trg_order_items_status after update of status on order_items
  for each row execute function trg_order_items_rollup();

-- ---------------------------------------------------------------------
-- Waiter calls
-- ---------------------------------------------------------------------
create table waiter_calls (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id      uuid not null references dining_tables(id) on delete cascade,
  session_id    uuid references table_sessions(id) on delete set null,
  type          waiter_call_type not null,
  note          text check (char_length(note) <= 200),
  status        waiter_call_status not null default 'open',
  acknowledged_by uuid references staff(id) on delete set null,
  created_at    timestamptz not null default now(),
  acknowledged_at timestamptz,
  resolved_at   timestamptz,
  response_seconds int generated always as
    (case when acknowledged_at is null then null
          else extract(epoch from (acknowledged_at - created_at))::int end) stored,
  check (acknowledged_at is null or acknowledged_at >= created_at)
);
create index idx_waiter_calls_open on waiter_calls(restaurant_id, created_at) where status <> 'resolved';

-- ---------------------------------------------------------------------
-- Payments & bill splitting
-- ---------------------------------------------------------------------
create table payments (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id    uuid not null references table_sessions(id) on delete restrict,
  split_mode    split_mode not null default 'none',
  split_label   text,                                  -- "Guest 2 of 4"
  method        payment_method not null,
  status        payment_status not null default 'pending',
  amount        numeric(10,2) not null check (amount > 0),
  tip           numeric(10,2) not null default 0 check (tip >= 0),
  provider      text,                                  -- 'stripe', 'raast', 'cash'
  provider_ref  text,
  receipt_email text check (receipt_email is null or receipt_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  receipt_sent_at timestamptz,
  created_at    timestamptz not null default now(),
  captured_at   timestamptz
);
create index idx_payments_session on payments(session_id);
create unique index uq_payments_provider_ref on payments(provider, provider_ref) where provider_ref is not null;

-- For "split by item": which order items a payment covers.
create table payment_items (
  payment_id    uuid not null references payments(id) on delete cascade,
  order_item_id uuid not null references order_items(id) on delete restrict,
  share         numeric(5,4) not null default 1 check (share > 0 and share <= 1),
  primary key (payment_id, order_item_id)
);

-- ---------------------------------------------------------------------
-- Reviews & instant recovery
-- ---------------------------------------------------------------------
create table reviews (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  session_id    uuid not null references table_sessions(id) on delete cascade,
  table_id      uuid not null references dining_tables(id) on delete cascade,
  rating        int not null check (rating between 1 and 5),
  comment       text check (char_length(comment) <= 1000),
  sentiment     numeric(4,3) check (sentiment between -1 and 1),   -- AI score
  topics        text[] not null default '{}',                      -- 'slow_service','cold_food'
  needs_recovery boolean generated always as (rating <= 2) stored,
  created_at    timestamptz not null default now(),
  unique (session_id)
);

create table vouchers (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  code          text not null unique check (code ~ '^[A-Z0-9-]{4,24}$'),
  percent_off   int check (percent_off between 1 and 100),
  amount_off    numeric(10,2) check (amount_off > 0),
  reason        text not null,                         -- 'review_recovery', 'trivia_win'
  issued_to_email text,
  expires_at    timestamptz not null,
  redeemed_at   timestamptz,
  created_at    timestamptz not null default now(),
  check ((percent_off is null) <> (amount_off is null))
);

create table review_recoveries (
  id            uuid primary key default gen_random_uuid(),
  review_id     uuid not null unique references reviews(id) on delete cascade,
  alerted_at    timestamptz not null default now(),
  handled_by    uuid references staff(id) on delete set null,
  handled_at    timestamptz,
  draft_message text not null,                         -- AI apology draft
  channel       text not null default 'email' check (channel in ('email', 'whatsapp', 'in_person')),
  voucher_id    uuid references vouchers(id) on delete set null,
  sent_at       timestamptz
);

-- Every low review opens a recovery case automatically.
create or replace function trg_reviews_recovery() returns trigger language plpgsql as $$
begin
  if new.rating <= 2 then
    insert into review_recoveries (review_id, draft_message)
    values (new.id, 'Draft pending: AI apology will be generated.');
    update dining_tables set status = 'needs_help' where id = new.table_id;
  end if;
  return new;
end $$;
create trigger trg_reviews_after_insert after insert on reviews
  for each row execute function trg_reviews_recovery();

-- ---------------------------------------------------------------------
-- Games (wait-time hub trivia)
-- ---------------------------------------------------------------------
create table game_sessions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  game_type     text not null default 'trivia',
  mode          text not null default 'table_vs_table' check (mode in ('tablemates', 'table_vs_table')),
  status        game_status not null default 'lobby',
  questions     jsonb not null default '[]',
  current_index int not null default 0 check (current_index >= 0),
  prize         text not null default 'Free dessert',
  winner_table_id uuid references dining_tables(id) on delete set null,
  winner_voucher_id uuid references vouchers(id) on delete set null,
  started_at    timestamptz,
  ended_at      timestamptz,
  created_at    timestamptz not null default now()
);

create table game_participants (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references game_sessions(id) on delete cascade,
  table_id      uuid not null references dining_tables(id) on delete cascade,
  player_name   text not null check (char_length(player_name) between 1 and 24),
  score         int not null default 0 check (score >= 0),
  joined_at     timestamptz not null default now(),
  unique (game_id, table_id, player_name)
);

create table game_answers (
  game_id        uuid not null references game_sessions(id) on delete cascade,
  participant_id uuid not null references game_participants(id) on delete cascade,
  question_index int  not null check (question_index >= 0),
  answer_index   int  not null check (answer_index >= 0),
  is_correct     boolean not null,
  answered_ms    int  not null check (answered_ms >= 0),
  primary key (participant_id, question_index)
);

-- ---------------------------------------------------------------------
-- Loyalty
-- ---------------------------------------------------------------------
create table loyalty_accounts (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  phone         text,
  email         text,
  display_name  text,
  created_at    timestamptz not null default now(),
  check (phone is not null or email is not null),
  unique (restaurant_id, phone),
  unique (restaurant_id, email)
);

-- Append-only ledger; balance = sum(points).
create table loyalty_points (
  id            bigint generated always as identity primary key,
  account_id    uuid not null references loyalty_accounts(id) on delete cascade,
  points        int  not null check (points <> 0),
  reason        loyalty_reason not null,
  order_id      uuid references orders(id) on delete set null,
  game_id       uuid references game_sessions(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index idx_loyalty_points_account on loyalty_points(account_id);

create view loyalty_balances as
  select a.id as account_id, a.restaurant_id, coalesce(sum(p.points), 0)::int as balance
    from loyalty_accounts a left join loyalty_points p on p.account_id = a.id
   group by a.id;

-- Never allow a redemption that would push the balance negative.
create or replace function trg_loyalty_no_negative() returns trigger language plpgsql as $$
declare v_balance int;
begin
  select coalesce(sum(points), 0) into v_balance from loyalty_points where account_id = new.account_id;
  if v_balance + new.points < 0 then
    raise exception 'Insufficient loyalty points: balance %, change %', v_balance, new.points
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_loyalty_points_guard before insert on loyalty_points
  for each row execute function trg_loyalty_no_negative();

-- ---------------------------------------------------------------------
-- Analytics helpers for the owner dashboard & AI forecaster
-- ---------------------------------------------------------------------
create view station_load as
  select s.id as station_id, s.restaurant_id, s.code, s.name, s.parallel_capacity,
         count(oi.id) filter (where oi.status = 'pending')  as pending_items,
         count(oi.id) filter (where oi.status = 'cooking')  as cooking_items,
         coalesce(sum(mi.prep_minutes * oi.quantity) filter (where oi.status in ('pending','cooking')), 0) as queued_minutes
    from kitchen_stations s
    left join order_items oi on oi.station_id = s.id
    left join menu_items mi on mi.id = oi.menu_item_id
   group by s.id;

create view hourly_sales as
  select restaurant_id, date_trunc('hour', created_at) as hour,
         count(*) as orders, sum(total) as revenue
    from orders where status <> 'cancelled'
   group by restaurant_id, date_trunc('hour', created_at);
