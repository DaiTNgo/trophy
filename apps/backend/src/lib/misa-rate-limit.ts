/**
 * MISA caps API calls per 60 seconds, per resource group. The limiter is a sliding window kept in
 * memory, so it counts the calls of this process only (the backend runs as one instance).
 */
export const MISA_RATE_LIMIT_WINDOW_MS = 60_000;

export const MISA_RATE_LIMITS = {
  account: 10,
  contacts: 200,
  customers: 200,
  products: 200,
  saleorders: 200,
  stocks: 200,
} as const;

export type MisaRateGroup = keyof typeof MISA_RATE_LIMITS;

/** How long a request may wait for a free slot before it fails and is retried later. */
export const MISA_DEFAULT_MAX_WAIT_MS = 10_000;

/** The group of a MISA resource path such as `/Customers/code?code=...`, or null when MISA sets no limit. */
export function misaRateGroup(resource: string): MisaRateGroup | null {
  const segment = resource.split(/[/?]/).find(Boolean)?.toLowerCase();
  return segment && segment in MISA_RATE_LIMITS ? (segment as MisaRateGroup) : null;
}

export class MisaRateLimitError extends Error {
  readonly status = 429;
  readonly group: MisaRateGroup;
  readonly retryAfterMs: number;

  constructor(group: MisaRateGroup, retryAfterMs: number) {
    super(`MISA ${group} rate limit reached (${MISA_RATE_LIMITS[group]} calls per 60 s)`);
    this.name = "MisaRateLimitError";
    this.group = group;
    this.retryAfterMs = retryAfterMs;
  }
}

const callTimes = new Map<MisaRateGroup, number[]>();

/** Test hook: forget every counted call. */
export function resetMisaRateLimits() {
  callTimes.clear();
}

type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Takes one call slot of the group, waiting for the oldest call to leave the window when the group
 * is full. Throws {@link MisaRateLimitError} when the wait would exceed `maxWaitMs`.
 */
export async function acquireMisaSlot(
  group: MisaRateGroup,
  maxWaitMs = MISA_DEFAULT_MAX_WAIT_MS,
  clock: Clock = realClock,
) {
  const limit = MISA_RATE_LIMITS[group];
  const startedAt = clock.now();
  for (;;) {
    const now = clock.now();
    const times = (callTimes.get(group) ?? []).filter(
      (time) => time > now - MISA_RATE_LIMIT_WINDOW_MS,
    );
    if (times.length < limit) {
      callTimes.set(group, [...times, now]);
      return;
    }
    callTimes.set(group, times);
    const waitMs = times[0]! + MISA_RATE_LIMIT_WINDOW_MS - now + 1;
    if (now - startedAt + waitMs > maxWaitMs) throw new MisaRateLimitError(group, waitMs);
    await clock.sleep(waitMs);
  }
}

/** A `fetch` that takes a slot of `group` for every attempt, retries included. */
export function rateLimitedFetch(group: MisaRateGroup | null, maxWaitMs?: number): typeof fetch {
  return async (input, init) => {
    if (group) await acquireMisaSlot(group, maxWaitMs);
    return fetch(input, init);
  };
}
