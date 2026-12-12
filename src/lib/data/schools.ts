import "server-only";

import type { Tables } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export type SchoolOption = Pick<Tables<"chapchap_schools">, "id" | "name">;

/** The school catalogue is readable by any enrolled mobile session (migration 002). */
export async function listSchools(): Promise<SchoolOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("chapchap_schools").select("id,name").order("name");
  if (error || !data) return [];
  return data;
}
