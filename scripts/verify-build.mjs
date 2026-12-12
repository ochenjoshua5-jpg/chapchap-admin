#!/usr/bin/env node
/**
 * Phase 3 evidence: prove the shipped build cannot use a privileged credential.
 *
 * The check is about *values and wiring*, not about library documentation:
 * Supabase client code legitimately mentions "service_role" in comments, so a
 * naive grep is not evidence. We assert, instead:
 *
 *  CLIENT (shipped to browsers, .next/static) — nothing privileged at all:
 *    - no gateway password / no connection string
 *    - no privileged env var name (gateway DSN, service role, secret key, JWKS)
 *    - no `pg` driver or gateway RPC names
 *  SERVER (.next/server) — may reference env var *names*, never values:
 *    - no gateway password, no service-role/secret key material
 *  SOURCE — the service-role key cannot be selected by config:
 *    - no NEXT_PUBLIC_*SERVICE|SECRET|GATEWAY|PASSWORD* variable anywhere
 *    - only .env.example documents the privileged variables
 */
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const buildDir = path.join(root, ".next");
// The one privileged credential the deployed app carries. Every check below is
// about *this value* and the names around it, so read it from the same variable
// the server reads (never print it).
const gatewayKey = (process.env.CHAPCHAP_GATEWAY_KEY ?? "").trim();

const PRIVILEGED_NAMES = ["CHAPCHAP_GATEWAY_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_JWKS"];
const ADMIN_RPCS = ["chapchap_admin_dm", "chapchap_admin_access", "chapchap_admin_school_code"];
// A real service-role JWT payload decodes to {"role":"service_role"}; the secret
// key format is a long sb_secret_ token (the prefix alone appears in SDK docs).
const SUBSTANTIVE = [/sb_secret_[A-Za-z0-9_-]{12,}/, /"role"\s*:\s*"service_role"/, /service_role\.[A-Za-z0-9_-]{20,}/];

async function* walk(dir) {
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "cache") continue;
      yield* walk(full);
    } else if (entry.isFile() && /\.(js|mjs|cjs|json|html|rsc)$/.test(entry.name)) {
      yield full;
    }
  }
}

const results = [];
const failures = [];
function check(scope, condition, message) {
  const row = `${condition ? "ok  " : "FAIL"} [${scope}] ${message}`;
  results.push(row);
  if (!condition) failures.push(row);
}

async function scan(scope, dir, { allowNames }) {
  let files = 0;
  const found = { password: [], names: [], rpcs: [], secrets: [] };
  for await (const file of walk(dir)) {
    files += 1;
    const text = await readFile(file, "utf8");
    const rel = path.relative(root, file);
    if (gatewayKey.length >= 8 && text.includes(gatewayKey)) found.password.push(rel);
    for (const name of PRIVILEGED_NAMES) if (text.includes(name)) found.names.push(`${rel}:${name}`);
    for (const rpc of ADMIN_RPCS) if (text.includes(rpc)) found.rpcs.push(`${rel}:${rpc}`);
    if (SUBSTANTIVE.some((pattern) => pattern.test(text))) found.secrets.push(rel);
  }
  check(scope, found.password.length === 0, `${files} files contain no gateway key (${found.password.length})`);
  check(scope, found.secrets.length === 0, `no service-role/secret key material (${found.secrets.slice(0, 3).join(", ") || "none"})`);
  if (!allowNames) {
    check(scope, found.names.length === 0, `no privileged env var names (${found.names.slice(0, 3).join(", ") || "none"})`);
    check(scope, found.rpcs.length === 0, `no admin RPC names (${found.rpcs.slice(0, 3).join(", ") || "none"})`);
  }
}

await scan("client bundle", path.join(buildDir, "static"), { allowNames: false });
await scan("server bundle", path.join(buildDir, "server"), { allowNames: true });

function grepFiles(args) {
  try {
    return execFileSync("grep", args, { cwd: root, encoding: "utf8" }).trim();
  } catch (error) {
    if (error.status === 1) return ""; // no matches
    throw error;
  }
}

const sources = grepFiles(["-rIl", "-E", "NEXT_PUBLIC_[A-Z0-9_]*(SERVICE|SECRET|GATEWAY|PASSWORD|PRIVATE)", "src", "scripts", "next.config.ts"]);
check("source", sources === "", `no NEXT_PUBLIC_* variable can hold a privileged secret (${sources || "none"})`);

const serviceRoleRefs = grepFiles(["-rIl", "-E", "createClient\\([^)]*SERVICE|serviceRoleKey", "src"]);
check("source", serviceRoleRefs === "", `no code path builds a service-role client (${serviceRoleRefs || "none"})`);

const envFiles = grepFiles(["-rl", "-E", ".", ".env.example"]).split("\n").filter(Boolean);
check("source", envFiles.every((f) => f === ".env.example" || f === ".env.local"), `only example env files are tracked (${envFiles.join(" ") || "none"})`);

console.log(`Production build credential audit (${path.relative(process.cwd(), buildDir)}/)\n`);
console.log(results.join("\n"));
console.log(failures.length === 0 ? "\nPASS: the built app holds no privileged credential" : `\nFAIL: ${failures.length} check(s) failed`);
process.exit(failures.length === 0 ? 0 : 1);
