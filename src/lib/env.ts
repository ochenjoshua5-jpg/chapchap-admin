import "server-only";

/**
 * Refuse to boot with the most dangerous misconfiguration we can check locally.
 *
 * Both keys the console reads are *privileged* secrets, so the check is the same
 * shape for each: decode a JWT and reject `service_role`, reject the new
 * `sb_secret_…` format, and reject anything that is not a real key at all.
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
  anonKey: string;
  /**
   * The `chapchap_gateway` role's own JWT, or `null` when the project has no
   * legacy JWT signing secret (new-style publishable/secret API keys).
   *
   * Why a role JWT: the console's RPCs are executable *only* by
   * `chapchap_gateway`, and PostgREST derives the SQL role from the token, so no
   * request header can promote an anon request. The role JWT is therefore the
   * whole privilege boundary — `CC_GATEWAY_REQUIRED=1` makes the app refuse to
   * boot without it. See DEPLOY.md.
   */
  gatewayKey: string | null;
  jwks: string | undefined;
  appUrl: string | undefined;
};

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const gatewayKey = process.env.CHAPCHAP_GATEWAY_KEY?.trim() || null;
  const jwks = process.env.SUPABASE_JWKS?.trim() || undefined;
  if (jwks) {
    type JwkLike = { kty?: string; use?: string; alg?: string };
    const keys = (JSON.parse(jwks) as { keys?: JwkLike[] }).keys ?? (JSON.parse(jwks) as JwkLike[]);
    if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => k.use && k.use !== "sig")) {
      throw new Error("SUPABASE_JWKS must be a non-empty JSON list of signing keys");
    }
  }
  rejectServiceRole(anonKey, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (gatewayKey) rejectServiceRole(gatewayKey, "CHAPCHAP_GATEWAY_KEY");
  if (process.env.CC_GATEWAY_REQUIRED === "1" && !gatewayKey) {
    throw new Error("CHAPCHAP_GATEWAY_KEY is required (CC_GATEWAY_REQUIRED=1). See DEPLOY.md.");
  }
  cached = {
    supabaseUrl,
    anonKey,
    gatewayKey,
    jwks,
    appUrl: process.env.APP_URL?.replace(/\/$/, ""),
  };
  return cached;
}
