import "server-only";

/**
 * A deliberately small fixed-window limiter for the expensive, audited endpoints
 * (CSV exports). It is *not* the security boundary — the boundary is the session,
 * the permission and the console RPC — it only stops one operator from turning a
 * single browser into a bulk-export loop.
 *
 * Process-local by design: a multi-instance deployment gets one window per
 * instance, which is documented in DEPLOY.md. If you need a global limit, back it
 * with Redis or a database counter, not with this map.
 */
type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();

export type LimitResult = { ok: true; remaining: number } | { ok: false; retryAfter: number };

export function rateLimit(key: string, limit: number, windowMs = 60_000, now = Date.now()): LimitResult {
  const existing = windows.get(key);
  if (!existing || existing.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }
  if (existing.count >= limit) return { ok: false, retryAfter: Math.ceil((existing.resetAt - now) / 1000) };
  existing.count += 1;
  return { ok: true, remaining: limit - existing.count };
}

/** Drop expired windows so the map cannot grow without bound in a long-lived process. */
export function pruneRateLimits(now = Date.now()) {
  for (const [key, window] of windows) if (window.resetAt <= now) windows.delete(key);
}

/** Test seam: forget every window (used by unit tests, never by request code). */
export function resetRateLimits() {
  windows.clear();
}
