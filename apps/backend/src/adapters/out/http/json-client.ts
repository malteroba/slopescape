import type { z } from 'zod';
import type { Logger } from '@/application/ports/logger';
import { loggingFetch } from './logging-fetch';
import { type FetchFn, type RetryOptions, fetchWithRetry } from './retrying-fetch';

export interface JsonClientOptions {
    userAgent: string;
    /** Requests and retries. */
    log: Logger;
    fetchFn?: FetchFn;
    retry?: RetryOptions;
}

/** Someone is waiting for the answer: fewer attempts than for downloads in the background. */
const RETRY: RetryOptions = { attempts: 2, baseDelayMs: 500, timeoutMs: 8_000 };

/** Reads and validates JSON of an external API, with retries (NFR-RESIL-001) and a log line per request. */
export class JsonClient {
    private readonly fetchFn: FetchFn;
    private readonly retry: RetryOptions;

    constructor(
        private readonly source: string,
        { userAgent, log, fetchFn = (input, init): Promise<Response> => fetch(input, init), retry }: JsonClientOptions
    ) {
        const logged = loggingFetch(fetchFn, log, source);
        this.fetchFn = (input, init) => logged(input, { ...init, headers: { 'User-Agent': userAgent } });
        this.retry = { ...RETRY, log, source, ...retry };
    }

    /** `decode` gets the body where it is not plain JSON. */
    async read<S extends z.ZodType>(
        url: string,
        schema: S,
        decode: (response: Response) => Promise<unknown> = (response) => response.json()
    ): Promise<z.infer<S>> {
        const response = await fetchWithRetry(this.fetchFn, url, this.retry);
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`${this.source} answered HTTP ${response.status}`);
        }
        return schema.parse(await decode(response));
    }
}
