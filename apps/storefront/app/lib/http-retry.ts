import pRetry from "p-retry";

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

class RetryableResponseError extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super(`Retryable HTTP status ${response.status}`);
    this.response = response;
  }
}

/**
 * Runs a GET/HEAD request with exponential backoff on network errors and 408/425/429/5xx.
 * Other methods run once. After the last attempt the final response is returned.
 */
export async function retryIdempotentFetch(
  run: () => Promise<Response>,
  method: string | undefined,
  retries = 2,
): Promise<Response> {
  const m = (method ?? "GET").toUpperCase();
  if (m !== "GET" && m !== "HEAD") return run();
  try {
    return await pRetry(
      async () => {
        const response = await run();
        if (RETRYABLE_STATUSES.has(response.status)) throw new RetryableResponseError(response);
        return response;
      },
      {
        retries,
        minTimeout: 300,
        factor: 2,
        randomize: true,
        shouldRetry: ({ error }) => error instanceof RetryableResponseError || error instanceof TypeError,
      },
    );
  } catch (error) {
    if (error instanceof RetryableResponseError) return error.response;
    throw error;
  }
}
