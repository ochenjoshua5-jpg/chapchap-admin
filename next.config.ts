import type { NextConfig } from "next";

/**
 * Content-Security-Policy.
 *
 * The console loads nothing from a third party: no CDN, no analytics, no fonts
 * outside the bundle. `connect-src` therefore only needs the Supabase project the
 * browser talks to for sign-in (TOTP) — it is read from the public env var, which
 * is already shipped to the browser anyway.
 *
 * `'unsafe-inline'` for scripts is the one concession: Next's hydration bootstrap
 * is inline, and a nonce-only policy can break hydration in a way this sandbox
 * cannot verify (no browser engine). Everything that limits the damage of an
 * injection — `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
 * `frame-ancestors 'none'`, no `unsafe-eval` in production — is on. DEPLOY.md says
 * how to move to a nonce and what to re-test when you do.
 */
function contentSecurityPolicy(): string {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "";
  const ws = supabase.replace(/^https:/, "wss:");
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    // Dev needs eval for the Turbopack runtime; production never emits it.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${supabase ? ` ${supabase} ${ws}` : ""}`,
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "upgrade-insecure-requests",
  ].join("; ");
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Keep the checkout clean: no generated agent instruction files.
  agentRules: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const csp = contentSecurityPolicy();
    const headers = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "Content-Security-Policy", value: csp },
      { key: "Cache-Control", value: "private, no-store" },
    ];
    // HSTS is only meaningful (and only safe) over HTTPS in a real deployment.
    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" });
    }
    return [
      {
        // Every page and route handler, including the export file.
        source: "/:path*",
        headers,
      },
    ];
  },
};

export default nextConfig;
