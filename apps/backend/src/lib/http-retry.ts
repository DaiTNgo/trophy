import pRetry from "p-retry";

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

export type FetchRetryOptions = {
  /** Extra attempts after the first one. */
  retries?: number;
  /** Allow retrying non-GET/HEAD requests. Only set for calls that are safe to repeat. */
  retryUnsafe?: boolean;
  minTimeoutMs?: number;
  /**
   * Abort each attempt that has not answered within this many milliseconds. Ignored when the
   * caller passes its own `signal`. A timed-out attempt is not retried.
   */
  timeoutMs?: number;
};

class RetryableResponseError extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super(`Retryable HTTP status ${response.status}`);
    this.response = response;
  }
}

function isIdempotent(method: string | undefined) {
  const m = (method ?? "GET").toUpperCase();
  return m === "GET" || m === "HEAD";
}

/**
 * `fetch` with exponential backoff on network errors and 408/425/429/5xx.
 * Non-idempotent methods are not retried unless `retryUnsafe` is set.
 * After the last attempt the final response is returned (or the network error thrown),
 * so callers keep their existing error handling.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const attempt = () =>
    fetchImpl(
      url,
      options.timeoutMs && !init.signal
        ? { ...init, signal: AbortSignal.timeout(options.timeoutMs) }
        : init,
    );
  if (!options.retryUnsafe && !isIdempotent(init.method)) return attempt();
  try {
    return await pRetry(
      async () => {
        const response = await attempt();
        if (RETRYABLE_STATUSES.has(response.status)) throw new RetryableResponseError(response);
        return response;
      },
      {
        retries: options.retries ?? 2,
        minTimeout: options.minTimeoutMs ?? 300,
        factor: 2,
        randomize: true,
        shouldRetry: ({ error }) =>
          error instanceof RetryableResponseError ||
          (error instanceof TypeError && !init.signal?.aborted),
      },
    );
  } catch (error) {
    if (error instanceof RetryableResponseError) return error.response;
    throw error;
  }
}
