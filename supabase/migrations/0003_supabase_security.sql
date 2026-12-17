-- =====================================================================
-- Mezbaan: Supabase security.
-- Browsers never talk to tables directly. Every read and write goes through
-- the Next.js server, which uses the service role key (bypasses RLS) and
-- checks the table's QR token. So: RLS on everywhere, no anon policies,
-- and the workflow functions are not callable from the browser.
-- Staff logins (Supabase Auth + per-role policies) arrive in Phase 7.
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'restaurants', 'staff', 'dining_tables', 'table_sessions', 'kitchen_stations',
    'menu_categories', 'menu_items', 'combo_components', 'modifier_groups', 'modifiers',
    'menu_item_modifier_groups', 'orders', 'order_items', 'order_item_modifiers',
    'waiter_calls', 'payments', 'payment_items', 'reviews', 'vouchers', 'review_recoveries',
    'game_sessions', 'game_participants', 'game_answers', 'loyalty_accounts', 'loyalty_points'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from anon, authenticated', t);
  end loop;
end $$;

-- Views run with the caller's rights, so RLS on the base tables applies.
alter view loyalty_balances set (security_invoker = true);
alter view station_load     set (security_invoker = true);
alter view hourly_sales     set (security_invoker = true);
revoke all on loyalty_balances, station_load, hourly_sales from anon, authenticated;

revoke execute on function
  refresh_table_status(uuid), open_table_session(uuid),
  place_order(uuid, jsonb, text, boolean), approve_order(uuid, uuid, int), cancel_order(uuid),
  advance_item(uuid, item_status), create_waiter_call(uuid, waiter_call_type, text),
  update_waiter_call(uuid, waiter_call_status, uuid), close_table_session(uuid),
  recalc_order_totals(uuid)
from public, anon, authenticated;

grant execute on function
  refresh_table_status(uuid), open_table_session(uuid),
  place_order(uuid, jsonb, text, boolean), approve_order(uuid, uuid, int), cancel_order(uuid),
  advance_item(uuid, item_status), create_waiter_call(uuid, waiter_call_type, text),
  update_waiter_call(uuid, waiter_call_status, uuid), close_table_session(uuid),
  recalc_order_totals(uuid)
to service_role;
