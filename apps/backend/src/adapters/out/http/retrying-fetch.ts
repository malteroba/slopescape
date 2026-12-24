import type { Logger } from '@/application/ports/logger';
import { redactUrl } from './logging-fetch';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface RetryOptions {
    /** Total attempts including the first one. */
    attempts?: number;
    baseDelayMs?: number;
    /** Statuses worth another attempt. */
    retryableStatus?: ReadonlySet<number>;
    /** Timeout of each attempt, including reading the body. */
    timeoutMs?: number;
    /** For large downloads: the timeout starts again with every received chunk, so only a stalled transfer is aborted. */
    streaming?: boolean;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    /** Receives a line before each retry. */
    log?: Logger;
    /** Name of the external API in log lines. */
    source?: string;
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
        retryableStatus = RETRYABLE_STATUS,
        streaming = false,
        sleep = (ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
        random = Math.random,
        log,
        source = 'http',
    } = options;
    for (let attempt = 1; ; attempt++) {
        const isLast = attempt >= attempts;
        let reason: string;
        try {
            const response = streaming
                ? await fetchStreaming(fetchFn, url, timeoutMs)
                : await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
            if (isLast || !retryableStatus.has(response.status)) return response;
            await response.body?.cancel();
            reason = `answered ${response.status}`;
        } catch (error) {
            if (isLast) throw error;
            reason = error instanceof Error ? error.message : String(error);
        }
        const delayMs = Math.round(baseDelayMs * 2 ** (attempt - 1) * (0.5 + random()));
        log?.warn(`[${source}] ${redactUrl(url)} ${reason}; retry ${attempt}/${attempts - 1} in ${delayMs} ms`, {
            source,
            url: redactUrl(url),
            reason,
            attempt,
            delayMs,
        });
        await sleep(delayMs);
    }
}

async function fetchStreaming(fetchFn: FetchFn, url: string, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(new Error(`no data received for ${timeoutMs} ms`)), timeoutMs);
    try {
        const response = await fetchFn(url, { signal });
        if (!response.body) {
            clearTimeout(timer);
            return response;
        }
        timer.refresh();
        const watched = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, output): void {
                timer.refresh();
                output.enqueue(chunk);
            },
            flush(): void {
                clearTimeout(timer);
            },
        });
        return new Response(response.body.pipeThrough(watched, { signal }), response);
    } catch (error) {
        clearTimeout(timer);
        throw error;
    }
}
