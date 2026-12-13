import { afterEach, describe, expect, it } from "vitest";

import { pruneRateLimits, rateLimit, resetRateLimits } from "@/lib/http/rate-limit";

describe("export rate limit", () => {
  afterEach(() => resetRateLimits());

  it("allows the limit and then refuses with a retry hint", () => {
    const now = 1_000;
    expect(rateLimit("k", 3, 60_000, now).ok).toBe(true);
    expect(rateLimit("k", 3, 60_000, now).ok).toBe(true);
    const third = rateLimit("k", 3, 60_000, now);
    expect(third.ok).toBe(true);
    const fourth = rateLimit("k", 3, 60_000, now);
    expect(fourth.ok).toBe(false);
    if (!fourth.ok) expect(fourth.retryAfter).toBe(60);
  });

  it("opens a fresh window when the old one expires", () => {
    expect(rateLimit("k", 1, 1_000, 0).ok).toBe(true);
    expect(rateLimit("k", 1, 1_000, 500).ok).toBe(false);
    expect(rateLimit("k", 1, 1_000, 1_000).ok).toBe(true);
  });

  it("counts each key separately", () => {
    expect(rateLimit("a", 1).ok).toBe(true);
    expect(rateLimit("b", 1).ok).toBe(true);
    expect(rateLimit("a", 1).ok).toBe(false);
  });

  it("drops expired windows so the map cannot grow forever", () => {
    rateLimit("old", 1, 1_000, 0);
    pruneRateLimits(5_000);
    expect(rateLimit("old", 1, 1_000, 5_000).ok).toBe(true);
  });
});
