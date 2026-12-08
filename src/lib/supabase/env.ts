export const supabaseUrl = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseKey = () =>
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** Demo mode serves in-memory sample data with no login. Never allowed in production. */
export function isDemo(): boolean {
  const on = process.env.DEMO_MODE === "1";
  if (on && process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_IN_PRODUCTION !== "yes-for-staging-preview") {
    throw new Error("DEMO_MODE must not be enabled in production");
  }
  return on;
}
