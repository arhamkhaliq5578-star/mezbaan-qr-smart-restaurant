-- =====================================================================
-- Mezbaan Phase 2: multi-restaurant platform, owner settings, phone + QR
-- loyalty, anonymous feedback, NFC/QR scan tracking and geofencing.
-- Additive only: Phase 1 tables are unchanged.
-- (Phase 1's loyalty_accounts / loyalty_points are superseded by
--  loyalty_members / loyalty_transactions below and are no longer used.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Restaurants: platform-level account fields (managed by the super admin)
-- ---------------------------------------------------------------------
alter table restaurants
  add column status          text not null default 'active' check (status in ('active', 'suspended')),
  add column plan            text not null default 'free'   check (plan in ('free', 'pro', 'premium')),
  add column owner_email     text check (owner_email is null or owner_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column owner_pin_hash  text,                       -- scrypt hash, set by the super admin
  add column allowed_modules text[] not null default '{}'
    check (allowed_modules <@ array['ai', 'loyalty', 'games', 'nfc_qr']::text[]);

-- ---------------------------------------------------------------------
-- Owner-editable settings (one row per restaurant)
-- ---------------------------------------------------------------------
create table restaurant_settings (
  restaurant_id     uuid primary key references restaurants(id) on delete cascade,
  -- Branding
  display_name      text check (char_length(display_name) <= 60),
  tagline           text check (char_length(tagline) <= 120),
  logo_url          text check (char_length(logo_url) <= 300000),   -- https URL or small data: URL
  brand_color       text not null default '#9f1239' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  accent_color      text not null default '#d97706' check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  -- Wi-Fi & links
  wifi_ssid         text check (char_length(wifi_ssid) <= 64),
  wifi_password     text check (char_length(wifi_password) <= 64),
  google_review_url text check (google_review_url is null or google_review_url ~ '^https://'),
  instagram_url     text check (instagram_url is null or instagram_url ~ '^https://'),
  youtube_url       text check (youtube_url is null or youtube_url ~ '^https://'),
  facebook_url      text check (facebook_url is null or facebook_url ~ '^https://'),
  tiktok_url        text check (tiktok_url is null or tiktok_url ~ '^https://'),
  -- Feature toggles shown on the guest hub
  feature_wifi            boolean not null default true,
  feature_loyalty         boolean not null default false,
  feature_games           boolean not null default false,
  feature_call_waiter     boolean not null default true,
  feature_feedback        boolean not null default true,
  feature_google_review   boolean not null default false,
  feature_social          boolean not null default false,
  feature_online_payments boolean not null default false,
  -- Loyalty rules
  loyalty_mode          text not null default 'stamps' check (loyalty_mode in ('stamps', 'points', 'tiers')),
  stamps_required       int  not null default 8   check (stamps_required between 2 and 50),
  stamp_reward          text not null default 'Free dessert' check (char_length(stamp_reward) between 1 and 80),
  points_per_100        int  not null default 10  check (points_per_100 between 1 and 1000),  -- per Rs 100 spent
  points_reward_at      int  not null default 500 check (points_reward_at > 0),
  points_reward         text not null default 'Rs 500 off' check (char_length(points_reward) between 1 and 80),
  tier_silver_visits    int  not null default 5   check (tier_silver_visits > 0),
  tier_gold_visits      int  not null default 15  check (tier_gold_visits > tier_silver_visits),
  tier_silver_perk      text not null default '5% off every visit',
  tier_gold_perk        text not null default '10% off + priority seating',
  stamp_cooldown_hours  int  not null default 12  check (stamp_cooldown_hours between 0 and 720),
  -- Geofence
  geofence_enabled  boolean not null default false,
  geofence_lat      double precision check (geofence_lat between -90 and 90),
  geofence_lng      double precision check (geofence_lng between -180 and 180),
  geofence_radius_m int not null default 100 check (geofence_radius_m between 20 and 1000),
  geofence_bypass   boolean not null default false,             -- demo / testing
  updated_at        timestamptz not null default now(),
  check (not geofence_enabled or (geofence_lat is not null and geofence_lng is not null))
);
create trigger trg_restaurant_settings_updated before update on restaurant_settings
  for each row execute function set_updated_at();

-- Every restaurant gets a settings row automatically.
create or replace function trg_restaurants_settings() returns trigger language plpgsql as $$
begin
  insert into restaurant_settings (restaurant_id, display_name, wifi_ssid, wifi_password)
  values (new.id, new.name, new.wifi_ssid, new.wifi_password)
  on conflict do nothing;
  return new;
end $$;
create trigger trg_restaurants_after_insert after insert on restaurants
  for each row execute function trg_restaurants_settings();

insert into restaurant_settings (restaurant_id, display_name, wifi_ssid, wifi_password)
select id, name, wifi_ssid, wifi_password from restaurants
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Loyalty: phone number is the identity, a personal QR code is the card
-- ---------------------------------------------------------------------
create table loyalty_members (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references restaurants(id) on delete cascade,
  phone           text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),   -- E.164, normalised by the app
  name            text not null check (char_length(name) between 1 and 60),
  card_code       text not null unique default ('MZ' || upper(encode(gen_random_bytes(6), 'hex'))),
  stamps          int  not null default 0 check (stamps >= 0),
  points          int  not null default 0 check (points >= 0),
  visits          int  not null default 0 check (visits >= 0),
  rewards_redeemed int not null default 0 check (rewards_redeemed >= 0),
  last_stamp_at   timestamptz,
  created_at      timestamptz not null default now(),
  unique (restaurant_id, phone)
);

create table loyalty_transactions (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  member_id     uuid not null references loyalty_members(id) on delete cascade,
  kind          text not null check (kind in ('visit', 'redeem', 'adjust')),
  source        text not null check (source in ('staff_scan', 'phone', 'self', 'admin')),
  stamps_delta  int  not null default 0,
  points_delta  int  not null default 0,
  table_id      uuid references dining_tables(id) on delete set null,
  note          text check (char_length(note) <= 200),
  created_at    timestamptz not null default now()
);
create index idx_loyalty_tx_member on loyalty_transactions(member_id, created_at desc);
create index idx_loyalty_tx_restaurant on loyalty_transactions(restaurant_id, created_at desc);

-- Record a visit. Enforces the cooldown (one stamp per X hours) under a row lock,
-- so two phones or two waiters tapping at once still give a single stamp.
create or replace function loyalty_add_visit(p_member_id uuid, p_source text, p_table_id uuid default null,
                                             p_spend numeric default 0)
returns loyalty_members language plpgsql as $$
declare
  m loyalty_members;
  s restaurant_settings;
  v_points int := 0;
  v_stamps int := 0;
begin
  select * into m from loyalty_members where id = p_member_id for update;
  if not found then
    raise exception 'Loyalty member not found' using errcode = 'no_data_found';
  end if;
  select * into s from restaurant_settings where restaurant_id = m.restaurant_id;

  if m.last_stamp_at is not null and s.stamp_cooldown_hours > 0
     and m.last_stamp_at > now() - make_interval(hours => s.stamp_cooldown_hours) then
    raise exception 'Already stamped for this visit. Next stamp after %',
      to_char(m.last_stamp_at + make_interval(hours => s.stamp_cooldown_hours), 'YYYY-MM-DD HH24:MI')
      using errcode = 'check_violation';
  end if;

  if s.loyalty_mode = 'points' then
    v_points := greatest(0, floor(coalesce(p_spend, 0) / 100) * s.points_per_100)::int;
  else
    v_stamps := 1;
  end if;

  update loyalty_members set stamps = stamps + v_stamps, points = points + v_points,
         visits = visits + 1, last_stamp_at = now()
   where id = m.id returning * into m;

  insert into loyalty_transactions (restaurant_id, member_id, kind, source, stamps_delta, points_delta, table_id)
  values (m.restaurant_id, m.id, 'visit', p_source, v_stamps, v_points, p_table_id);
  return m;
end $$;

-- Redeem the reward once the card is full (stamps) or the threshold is reached (points).
create or replace function loyalty_redeem(p_member_id uuid) returns loyalty_members language plpgsql as $$
declare
  m loyalty_members;
  s restaurant_settings;
begin
  select * into m from loyalty_members where id = p_member_id for update;
  if not found then
    raise exception 'Loyalty member not found' using errcode = 'no_data_found';
  end if;
  select * into s from restaurant_settings where restaurant_id = m.restaurant_id;

  if s.loyalty_mode = 'points' then
    if m.points < s.points_reward_at then
      raise exception 'Not enough points yet' using errcode = 'check_violation';
    end if;
    update loyalty_members set points = points - s.points_reward_at, rewards_redeemed = rewards_redeemed + 1
     where id = m.id returning * into m;
    insert into loyalty_transactions (restaurant_id, member_id, kind, source, points_delta)
    values (m.restaurant_id, m.id, 'redeem', 'staff_scan', -s.points_reward_at);
  elsif s.loyalty_mode = 'stamps' then
    if m.stamps < s.stamps_required then
      raise exception 'Card is not full yet' using errcode = 'check_violation';
    end if;
    update loyalty_members set stamps = stamps - s.stamps_required, rewards_redeemed = rewards_redeemed + 1
     where id = m.id returning * into m;
    insert into loyalty_transactions (restaurant_id, member_id, kind, source, stamps_delta)
    values (m.restaurant_id, m.id, 'redeem', 'staff_scan', -s.stamps_required);
  else
    raise exception 'Tier perks apply automatically; nothing to redeem' using errcode = 'check_violation';
  end if;
  return m;
end $$;

-- ---------------------------------------------------------------------
-- Anonymous feedback and NFC / QR scan tracking
-- ---------------------------------------------------------------------
create table anonymous_feedback (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id      uuid references dining_tables(id) on delete set null,
  rating        int check (rating between 1 and 5),
  category      text not null default 'general' check (category in ('food', 'service', 'cleanliness', 'price', 'general')),
  message       text not null check (char_length(message) between 3 and 1000),
  created_at    timestamptz not null default now()
);
create index idx_feedback_restaurant on anonymous_feedback(restaurant_id, created_at desc);

create table table_scans (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references restaurants(id) on delete cascade,
  table_id      uuid not null references dining_tables(id) on delete cascade,
  source        text not null check (source in ('nfc', 'qr', 'link')),
  created_at    timestamptz not null default now()
);
create index idx_table_scans_restaurant on table_scans(restaurant_id, created_at desc);

-- ---------------------------------------------------------------------
-- Security: same model as Phase 1 (server-only access)
-- ---------------------------------------------------------------------
alter table restaurant_settings  enable row level security;
alter table loyalty_members      enable row level security;
alter table loyalty_transactions enable row level security;
alter table anonymous_feedback   enable row level security;
alter table table_scans          enable row level security;
revoke all on restaurant_settings, loyalty_members, loyalty_transactions, anonymous_feedback, table_scans
  from anon, authenticated;
revoke execute on function loyalty_add_visit(uuid, text, uuid, numeric), loyalty_redeem(uuid)
  from public, anon, authenticated;
grant execute on function loyalty_add_visit(uuid, text, uuid, numeric), loyalty_redeem(uuid) to service_role;
