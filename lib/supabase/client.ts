import { createClient } from "@supabase/supabase-js";

import { getSupabaseEnv } from "./env";

export function createSupabaseClient() {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey);
}
