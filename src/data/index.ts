import { isDemo } from "../lib/supabase/env";
import { serverClient } from "../lib/supabase/server";
import { demoRepo } from "./demo-repo";
import { supabaseRepo } from "./supabase-repo";
import type { Repo } from "./types";

export async function getRepo(): Promise<Repo> {
  return isDemo() ? demoRepo() : supabaseRepo(await serverClient());
}
