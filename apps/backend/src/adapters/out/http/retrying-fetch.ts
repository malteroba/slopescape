export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface RetryOptions {
    /** Total attempts including the first one. */
    attempts?: number;
    baseDelayMs?: number;
    /** Per-attempt timeout until the response headers arrive. */
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
}

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

/**
 * Fetch with exponential backoff and jitter on network errors, timeouts and 429/502/503/504
 * (NFR-RESIL-001). Other responses – including errors – are returned unchanged.
 */
export async function fetchWithRetry(fetchFn: FetchFn, url: string, options: RetryOptions = {}): Promise<Response> {
    const {
        attempts = 4,
        baseDelayMs = 1000,
        timeoutMs = 30_000,
        sleep = (ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
        random = Math.random,
    } = options;
    for (let attempt = 1; ; attempt++) {
        const isLast = attempt >= attempts;
        try {
            const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
            if (isLast || !RETRYABLE_STATUS.has(response.status)) return response;
            await response.body?.cancel();
        } catch (error) {
            if (isLast) throw error;
        }
        await sleep(baseDelayMs * 2 ** (attempt - 1) * (0.5 + random()));
    }
}
