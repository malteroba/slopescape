import type { z } from 'zod';
import type { Logger } from '@/application/ports/logger';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import { loggingFetch } from './logging-fetch';
import { type FetchFn, type RetryOptions, fetchWithRetry } from './retrying-fetch';

export interface JsonClientOptions {
    userAgent: string;
    /** Sent with every request, e.g. to log in. */
    headers?: Readonly<Record<string, string>>;
    /** Requests and retries. */
    log: Logger;
    fetchFn?: FetchFn;
    retry?: RetryOptions;
    /** Limits the requests at the same time, over all clients that share it; no limit if missing. */
    limiter?: ConcurrencyLimiter;
}

/** Someone is waiting for the answer: fewer attempts than for downloads in the background. */
const RETRY: RetryOptions = { attempts: 2, baseDelayMs: 500, timeoutMs: 8_000 };

const PARTIAL_CONTENT = 206;

/** The API answered with an error status. */
export class HttpStatusError extends Error {
    override readonly name = 'HttpStatusError';

    constructor(
        source: string,
        readonly status: number,
        /** From `Retry-After`, if given in seconds. */
        readonly retryAfterMs?: number
    ) {
        super(`${source} answered HTTP ${status}`);
    }
}

/** Reads and validates JSON of an external API, with retries (NFR-RESIL-001) and a log line per request. */
export class JsonClient {
    private readonly fetchFn: FetchFn;
    private readonly retry: RetryOptions;
    private readonly limiter: ConcurrencyLimiter;

    constructor(
        private readonly source: string,
        {
            userAgent,
            headers,
            log,
            fetchFn = (input, init): Promise<Response> => fetch(input, init),
            retry,
            limiter = new ConcurrencyLimiter(Infinity),
        }: JsonClientOptions
    ) {
        const logged = loggingFetch(fetchFn, log, source);
        this.fetchFn = (input, init) => logged(input, { ...init, headers: { ...headers, ...init?.headers, 'User-Agent': userAgent } });
        this.limiter = limiter;
        this.retry = { ...RETRY, log, source, ...retry };
    }

    /** `decode` gets the body where it is not plain JSON. */
    read<S extends z.ZodType>(
        url: string,
        schema: S,
        decode: (response: Response) => Promise<unknown> = (response) => response.json()
    ): Promise<z.infer<S>> {
        return this.limiter.run(() => this.request(url, schema, decode));
    }

    /** The whole lines within the last `bytes` of a text file (UTF-8), or all of it if it is shorter or the server gives no parts. */
    readEnd(url: string, bytes: number): Promise<{ text: string; isWhole: boolean }> {
        return this.limiter.run(async () => {
            const fetchEnd: FetchFn = (input, init) => this.fetchFn(input, { ...init, headers: { Range: `bytes=-${bytes}` } });
            const response = await fetchWithRetry(fetchEnd, url, this.retry);
            await this.expectOk(response);
            const text = await response.text();
            const isWhole = response.status !== PARTIAL_CONTENT || (response.headers.get('Content-Range') ?? '').startsWith('bytes 0-');
            // the first line may have been cut
            return { text: isWhole ? text : text.slice(text.indexOf('\n') + 1), isWhole };
        });
    }

    /**
     * The lines of a large text file, as many at a time as have arrived. The timeout counts from one part to the next, and the next
     * request starts after the last line. A transfer that breaks off is not repeated.
     *
     * @param options.gzipped for a file that is compressed itself.
     */
    async *readLines(url: string, { gzipped = false }: { gzipped?: boolean } = {}): AsyncGenerator<string[]> {
        const release = await this.limiter.acquire();
        try {
            const response = await fetchWithRetry(this.fetchFn, url, { ...this.retry, streaming: true });
            await this.expectOk(response);
            let rest = '';
            const decoder = new TextDecoder();
            // `fetch` has already unpacked it if the server declares that as the encoding
            const isPacked = gzipped && !response.headers.has('Content-Encoding');
            const body = isPacked ? response.body?.pipeThrough(new DecompressionStream('gzip')) : response.body;
            for await (const chunk of (body ?? []) as AsyncIterable<Uint8Array>) {
                const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
                rest = lines.pop() ?? '';
                yield lines;
            }
            if (rest) yield [rest];
        } finally {
            release();
        }
    }

    /** Reads the body too, so that the next request starts after the transfer. */
    private async request<S extends z.ZodType>(
        url: string,
        schema: S,
        decode: (response: Response) => Promise<unknown>
    ): Promise<z.infer<S>> {
        const response = await fetchWithRetry(this.fetchFn, url, this.retry);
        await this.expectOk(response);
        return schema.parse(await decode(response));
    }

    private async expectOk(response: Response): Promise<void> {
        if (!response.ok) {
            await response.body?.cancel();
            const retryAfterS = Number(response.headers.get('Retry-After') ?? NaN);
            throw new HttpStatusError(this.source, response.status, retryAfterS > 0 ? retryAfterS * 1000 : undefined);
        }
    }
}
