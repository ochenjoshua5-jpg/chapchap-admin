import "server-only";

/**
 * Refuse to boot with the most dangerous misconfiguration we can check locally.
 *
 * The console reads exactly one Supabase key: the *publishable* one, which is safe
 * for the browser and carries no privileges beyond the RLS policies. A
 * service-role key or an `sb_secret_…` key would silently bypass every policy, so
 * either is a boot error. The `sb_secret` key is never read by this app at all —
 * Auth admin tasks are done in the dashboard or a one-off script, server-side.
 */
function rejectServiceRole(value: string, name: string) {
  const parts = value.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as { role?: string };
      if (payload.role === "service_role") throw new Error(`${name} must not be a Supabase service-role key`);
    } catch (error) {
      if (error instanceof Error && error.message.includes("service-role")) throw error;
      // Not a JWT: fall through to the prefix check.
    }
  }
  if (value.startsWith("sb_secret_")) throw new Error(`${name} must not be a Supabase secret key`);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}. See .env.example.`);
  return value;
}

let cached: ServerEnv | undefined;

export type ServerEnv = {
  supabaseUrl: string;
  /** Publishable key. The only Supabase credential this app reads. */
  anonKey: string;
  jwks: string | undefined;
  appUrl: string | undefined;
};

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const jwks = process.env.SUPABASE_JWKS?.trim() || undefined;
  if (jwks) {
    type JwkLike = { kty?: string; use?: string; alg?: string };
    const keys = (JSON.parse(jwks) as { keys?: JwkLike[] }).keys ?? (JSON.parse(jwks) as JwkLike[]);
    if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => k.use && k.use !== "sig")) {
      throw new Error("SUPABASE_JWKS must be a non-empty JSON list of signing keys");
    }
  }
  rejectServiceRole(anonKey, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  cached = {
    supabaseUrl,
    anonKey,
    jwks,
    appUrl: process.env.APP_URL?.replace(/\/$/, ""),
  };
  return cached;
}
