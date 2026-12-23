// Run: npx tsx scripts/test-rate-limit.ts
import assert from "node:assert/strict";
import { checkRateLimit } from "../lib/rate-limit";

const blocked = (user: string, now: number) => {
  try {
    checkRateLimit(user, now);
    return 0;
  } catch (e: any) {
    assert.equal(e.statusCode, 429);
    return e.details.retryAfter as number;
  }
};

// 100 a minute, then blocked until the first one is a minute old
for (let i = 0; i < 100; i++) assert.equal(blocked("a", 0), 0);
assert.equal(blocked("a", 30_000), 30);
assert.equal(blocked("b", 30_000), 0, "another user is not affected");
assert.equal(blocked("a", 60_000), 0);

// 1000 an hour, even when each minute is under its limit
for (let i = 0; i < 1000; i++) assert.equal(blocked("c", i * 1000), 0);
assert.equal(blocked("c", 1_000_000), 2600);
assert.equal(blocked("c", 3_600_000), 0);
console.log("rate limit ok");
