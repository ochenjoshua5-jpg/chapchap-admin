#!/usr/bin/env node
/**
 * Phase 3 evidence: run the real app and assert the guarded behaviour over HTTP.
 *
 * Starts nothing itself — point it at a running `next dev` server with
 * CC_DEV_FIXTURES=1 (non-production). Each case sets one fixture cookie; the
 * fixtures are inert without that server flag and cannot touch the database.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/verify-shell.mjs
 */
const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";

const cases = [
  { name: "ordinary user (no staff row)", cookie: "nonstaff", path: "/admin", expect: 307, location: "/login?error=not_staff" },
  { name: "staff without MFA", cookie: "nomfa", path: "/admin", expect: 307, location: "/mfa" },
  { name: "verified admin", cookie: "admin", path: "/admin", expect: 200, body: ["Your access", "All schools in the network", "global scope", "Read DMs"], absent: ["Manage staff", "Maintenance</"] },
  { name: "verified moderator", cookie: "moderator", path: "/admin", expect: 200, body: ["2 assigned school(s)", "Decide reports"], absent: ["Read DMs", "Manage staff", "Maintenance"] },
  { name: "moderator cannot open staff module", cookie: "moderator", path: "/admin/staff", expect: 404 },
  { name: "moderator sidebar hides DM and staff modules", cookie: "moderator", path: "/admin", expect: 200, absent: ["Message oversight", "Staff &amp; permissions", "Maintenance"] },
  { name: "admin is denied the super-admin maintenance module", cookie: "admin", path: "/admin/maintenance", expect: 404 },

  { name: "super admin can open maintenance", cookie: "super_admin", path: "/admin/maintenance", expect: 200, body: ["Maintenance", "Planned"] },
  { name: "no cookie on protected route", path: "/admin", expect: 307, location: "/login" },
  { name: "health endpoint", path: "/api/health", expect: 200, body: ['"ok":true'] },
  { name: "design preview disabled", path: "/design-preview", expect: 404 },
];

let failures = 0;
const rows = [];
for (const test of cases) {
  const headers = {};
  if (test.cookie) headers.cookie = `cc-fixture=${test.cookie}`;
  let response;
  try {
    response = await fetch(`${base}${test.path}`, { headers, redirect: "manual" });
  } catch (error) {
    rows.push(`FAIL ${test.name}: server unreachable (${error.message})`);
    failures += 1;
    continue;
  }
  const body = await response.text();
  const problems = [];
  if (response.status !== test.expect) problems.push(`status ${response.status} != ${test.expect}`);
  if (test.location) {
    const location = response.headers.get("location") ?? "";
    if (!location.endsWith(test.location)) problems.push(`location ${location} != ${test.location}`);
  }
  for (const needle of test.body ?? []) if (!body.includes(needle)) problems.push(`missing "${needle}"`);
  for (const needle of test.absent ?? []) if (body.includes(needle)) problems.push(`unexpected "${needle}"`);
  if (problems.length === 0) {
    rows.push(`ok   ${test.name} (${test.path} -> ${response.status})`);
  } else {
    failures += 1;
    rows.push(`FAIL ${test.name} (${test.path}): ${problems.join("; ")}`);
  }
}

console.log(rows.join("\n"));
console.log(`\n${cases.length - failures}/${cases.length} shell checks passed`);
process.exit(failures === 0 ? 0 : 1);
