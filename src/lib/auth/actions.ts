"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

/**
 * Authentication actions.
 *
 * Credentials are verified by Supabase Auth directly from the browser (anon key),
 * so a password never passes through our server. These actions only clear or
 * re-check sessions; a forged sign-out is harmless and no platform data changes.
 */

export async function signOutAction() {
  const supabase = await createClient();
  // Revoke this device's session; other devices keep theirs.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?signed_out=1");
}
