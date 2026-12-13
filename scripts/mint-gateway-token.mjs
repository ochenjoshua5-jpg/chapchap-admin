#!/usr/bin/env node
/**
 * Mint the `chapchap_gateway` role JWT used by CHAPCHAP_GATEWAY_KEY.
 *
 * Read the project's **legacy JWT secret** (Supabase → Project Settings → API →
 * JWT Settings → "Legacy JWT secret", or `JWT_SECRET` in a self-hosted stack)
 * into `PROJECT_JWT_SECRET` yourself. The secret is read from the environment and
 * is never printed, logged or written to a file by this script.
 *
 *   PROJECT_JWT_SECRET=... node scripts/mint-gateway-token.mjs
 *
 * Paste the printed token straight into Vercel as `CHAPCHAP_GATEWAY_KEY`
 * (Sensitive) and set `CC_GATEWAY_REQUIRED=1`, then redeploy.
 *
 * Why this is safe to hand out: PostgREST derives the SQL role from the token,
 * so this token can only ever be `chapchap_gateway` — the NOLOGIN role that the
 * migrations grant the console RPCs to and nothing else. It has no table access,
 * it cannot be a service role, and every RPC it calls still re-authorizes the
 * operator's own claims (verified separately) and writes an audit row.
 *
 * Rotate by changing the project JWT secret and re-running this: every old token
 * dies with the secret. Do not shorten `exp` below the longest shift you expect
 * the console to run unattended; a 30-day token is the practical minimum.
 */
import { createHmac } from "node:crypto";

const secret = (process.env.PROJECT_JWT_SECRET ?? "").trim();
if (!secret) {
  console.error("Set PROJECT_JWT_SECRET to the project's legacy JWT secret. It is not printed by this script.");
  process.exit(1);
}
if (secret.length < 24) {
  console.error("PROJECT_JWT_SECRET looks too short to be a JWT secret.");
  process.exit(1);
}

const days = Number.parseInt(process.env.GATEWAY_TOKEN_DAYS ?? "30", 10);
if (!Number.isFinite(days) || days < 1 || days > 365) {
  console.error("GATEWAY_TOKEN_DAYS must be between 1 and 365.");
  process.exit(1);
}

const issued = Math.floor(Date.now() / 1000);
const claims = {
  // The SQL role PostgREST will `SET ROLE` to. Never `service_role`.
  role: "chapchap_gateway",
  iss: "chapchap-command-centre",
  aud: "chapchap-gateway",
  sub: "chapchap-command-centre", // no user identity: operator claims come per request
  iat: issued,
  exp: issued + days * 86_400,
};

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}`;
const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");

console.error(`// role=chapchap_gateway exp=${new Date(claims.exp * 1000).toISOString()} (${days} days)`);
process.stdout.write(`${unsigned}.${signature}\n`);
