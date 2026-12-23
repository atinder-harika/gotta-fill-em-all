import { RATE_LIMITS } from "./constants";
import { RateLimitError } from "./errors";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// shortcut: kept in the memory of one server, move to a shared store when there is more than one
const requests = new Map<string, number[]>();

/** Counts one request, or throws a 429 when the user is over the minute or hour limit. */
export function checkRateLimit(userId: string, now = Date.now()) {
  const times = (requests.get(userId) ?? []).filter((t) => now - t < HOUR);
  requests.set(userId, times);

  // The request that has to expire before there's room again.
  const inTheWay = (limit: number, window: number) => {
    const oldest = times[times.length - limit];
    return oldest !== undefined && now - oldest < window ? oldest + window - now : 0;
  };
  const wait = Math.max(
    inTheWay(RATE_LIMITS.REQUESTS_PER_MINUTE, MINUTE),
    inTheWay(RATE_LIMITS.REQUESTS_PER_HOUR, HOUR)
  );
  if (wait > 0) throw new RateLimitError(Math.ceil(wait / 1000));
  times.push(now);
}
