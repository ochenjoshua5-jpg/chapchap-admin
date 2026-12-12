import "server-only";

/** Refuse to boot with the most dangerous misconfiguration we can check locally. */
function rejectServiceRole(value: string, name: string) {
  // Supabase service-role JWTs carry {"role":"service_role"}. Detect by decoding the payload.
  const parts = value.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as { role?: string };
      if (payload.role === "service_role") throw new Error(`${name} must not be a Supabase service-role key`);
    } catch (error) {
      if (error instanceof Error && error.message.includes("service-role")) throw error;
      // Not a JWT (new-format secret keys): fall through to the prefix check.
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
  gatewayUrl: string;
  jwks: string | undefined;
  appUrl: string | undefined;
};

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const gatewayUrl = required("CHAPCHAP_GATEWAY_DATABASE_URL");
  const jwks = process.env.SUPABASE_JWKS?.trim() || undefined;
  if (jwks) {
    type JwkLike = { kty?: string; use?: string; alg?: string };
    const keys = (JSON.parse(jwks) as { keys?: JwkLike[] }).keys ?? (JSON.parse(jwks) as JwkLike[]);
    if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => k.use && k.use !== "sig")) {
      throw new Error("SUPABASE_JWKS must be a non-empty JSON list of signing keys");
    }
  }
  rejectServiceRole(anonKey, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  rejectServiceRole(gatewayUrl, "CHAPCHAP_GATEWAY_DATABASE_URL");
  if (!/^postgres(ql)?:\/\//.test(gatewayUrl)) {
    throw new Error("CHAPCHAP_GATEWAY_DATABASE_URL must be a postgres:// connection string");
  }
  cached = {
    supabaseUrl,
    anonKey,
    gatewayUrl,
    jwks,
    appUrl: process.env.APP_URL?.replace(/\/$/, ""),
  };
  return cached;
}
