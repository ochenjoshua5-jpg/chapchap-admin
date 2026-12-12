import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

/**
 * The acceptance evidence for the moderation phase.
 *
 * A staff member bans a student in the dashboard; the student's own session then
 * cannot write, and the student's posts are gone from the app. Everything runs
 * against the real stack: the dashboard signs in through Supabase Auth with TOTP,
 * and the student session talks to PostgREST with its own access token — exactly
 * what the mobile app does.
 *
 * Required environment (see docs/evidence/README.md):
 *   CC_BASE_URL                  the running dashboard
 *   CC_STAFF_EMAIL               staff account, role admin or super_admin
 *   CC_STAFF_PASSWORD
 *   CC_STAFF_TOTP_SECRET         base32 TOTP secret (or CC_STAFF_TOTP_CODE)
 *   NEXT_PUBLIC_SUPABASE_URL     same project as the dashboard
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY
 *   CC_STUDENT_EMAIL             the account that will be banned
 *   CC_STUDENT_PASSWORD
 */
const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "CC_STAFF_EMAIL",
  "CC_STAFF_PASSWORD",
  "CC_STUDENT_EMAIL",
  "CC_STUDENT_PASSWORD",
] as const;

const missing = required.filter((name) => !process.env[name]);
test.skip(missing.length > 0, `missing environment: ${missing.join(", ")}`);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** RFC 4648 base32 → bytes, so a TOTP code can be computed without a dependency. */
function base32Decode(input: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.replace(/=+$/, "").toUpperCase().replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index === -1) throw new Error("invalid base32 secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

async function totp(secret: string) {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = Math.floor(Date.now() / 30_000);
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setBigUint64(0, BigInt(counter));
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, buffer));
  const offset = digest[digest.length - 1]! & 0x0f;
  const code = ((digest[offset]! & 0x7f) << 24) | (digest[offset + 1]! << 16) | (digest[offset + 2]! << 8) | digest[offset + 3]!;
  return String(code % 1_000_000).padStart(6, "0");
}

async function studentSession() {
  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: process.env.CC_STUDENT_EMAIL!, password: process.env.CC_STUDENT_PASSWORD! });
  expect(error, "student sign-in").toBeNull();
  const token = data.session?.access_token;
  expect(token, "student access token").toBeTruthy();
  const user = data.user!;
  const authed = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  return { token: token!, userId: user.id, client: authed };
}

/** One write attempt through PostgREST. Returns whether it was accepted. */
async function tryWritePost(token: string, authorId: string, body: string) {
  const response = await fetch(`${supabaseUrl}/rest/v1/chapchap_posts`, {
    method: "POST",
    headers: { apikey: anonKey, authorization: `Bearer ${token}`, "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({ author_id: authorId, body, record: {} }),
  });
  return { status: response.status, accepted: response.ok };
}

test.describe("moderation: ban is enforced, not just displayed", () => {
  test("a banned student cannot write and their posts vanish", async ({ page }) => {
    const student = await studentSession();

    // --- 0. the student can write before the ban -------------------------------
    const before = await tryWritePost(student.token, student.userId, `e2e before ban ${Date.now()}`);
    expect(before.status, "student write before ban").toBeLessThan(300);

    const { data: postsBefore } = await student.client.from("chapchap_posts").select("id").eq("author_id", student.userId);
    expect((postsBefore ?? []).length, "student sees own posts before ban").toBeGreaterThan(0);

    // --- 1. a staff member bans the account in the dashboard --------------------
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(process.env.CC_STAFF_EMAIL!);
    await page.getByLabel(/password/i).fill(process.env.CC_STAFF_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    // TOTP step, if this staff account has not completed it in this context.
    if (await page.getByLabel(/verification code|authenticator/i).isVisible().catch(() => false)) {
      const code = process.env.CC_STAFF_TOTP_CODE ?? (await totp(process.env.CC_STAFF_TOTP_SECRET!));
      await page.getByLabel(/verification code|authenticator/i).fill(code);
      await page.getByRole("button", { name: /verify/i }).click();
    }

    await page.goto(`/admin/users/${student.userId}`);
    await expect(page.getByRole("heading", { name: /^@/ })).toBeVisible();

    await page.getByRole("button", { name: "Ban" }).click();
    await page.getByLabel(/reason/i).fill("e2e evidence: banning this account to prove enforcement");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Ban account" }).click();
    await expect(page.getByText(/written to the audit log/i)).toBeVisible();

    // The dashboard reports the new state from the database, not from local state.
    await page.reload();
    await expect(page.getByText("Banned", { exact: true })).toBeVisible();

    // --- 2. the same student session can no longer write -----------------------
    const after = await tryWritePost(student.token, student.userId, `e2e after ban ${Date.now()}`);
    expect(after.accepted, "student write after ban must be refused").toBe(false);
    expect([401, 403], "PostgREST refusal status").toContain(after.status);

    // --- 3. the student's posts are gone ---------------------------------------
    const { data: postsAfter } = await student.client.from("chapchap_posts").select("id").eq("author_id", student.userId);
    expect(postsAfter ?? [], "student sees no posts after ban").toHaveLength(0);

    const { data: profileAfter } = await student.client.from("chapchap_profiles").select("id").eq("id", student.userId);
    expect(profileAfter ?? [], "student profile is no longer readable").toHaveLength(0);

    // --- 4. the operator can prove it from the dashboard, on the record --------
    await page.goto(`/admin/users/${student.userId}`);
    await page.getByLabel(/student access token/i).fill(student.token);
    await page.getByLabel(/^reason/i).last().fill("e2e evidence: replay the student's requests");
    await page.getByRole("button", { name: /run enforcement check/i }).click();
    await expect(page.getByText(/Enforcement confirmed/i)).toBeVisible();
  });
});
