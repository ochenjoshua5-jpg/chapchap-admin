import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import type { Database } from "@/lib/database.types";
import { serverEnv } from "@/lib/env";

/**
 * Request-scoped Supabase client. Uses only the anon key; every read/write is
 * subject to the mobile app's RLS. Never construct this in a browser bundle.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { supabaseUrl, anonKey } = serverEnv();

  return createServerClient<Database>(supabaseUrl, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component; the proxy refreshes cookies for these requests.
        }
      },
    },
  });
}
