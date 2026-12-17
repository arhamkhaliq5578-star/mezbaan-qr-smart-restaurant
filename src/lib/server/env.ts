import "server-only";

/** Server configuration. Without Supabase keys the app runs in demo mode (in-memory). */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  restaurantSlug: process.env.MEZBAAN_RESTAURANT_SLUG ?? "mezbaan",
  staffPin: process.env.STAFF_PIN ?? "",
  staffSecret: process.env.STAFF_SESSION_SECRET ?? "",
};

export const supabaseEnabled = () => Boolean(env.supabaseUrl && env.supabaseServiceKey);
export const isProduction = () => process.env.NODE_ENV === "production";
