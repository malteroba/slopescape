import { describe, expect, it } from 'vitest';
import { type FetchFn, fetchWithRetry } from '@/adapters/out/http/retrying-fetch';
import { FakeLogger } from '~/fakes/fake-logger';

const sequence = (...results: (number | Error)[]): { fetchFn: FetchFn; calls: () => number } => {
    let calls = 0;
    const fetchFn: FetchFn = async () => {
        const result = results[Math.min(calls++, results.length - 1)]!;
        if (result instanceof Error) throw result;
        return Promise.resolve(new Response('body', { status: result }));
    };
    return { fetchFn, calls: () => calls };
};

describe('fetchWithRetry', () => {
    const delays: number[] = [];
    const options = {
        sleep: async (ms: number): Promise<void> => {
            delays.push(ms);
            return Promise.resolve();
        },
        random: (): number => 0.5,
    };

    it('retries retryable status codes and network errors with exponential backoff', async () => {
        delays.length = 0;
        const { fetchFn, calls } = sequence(503, new Error('reset'), 200);

        const response = await fetchWithRetry(fetchFn, 'https://example.org', { ...options, baseDelayMs: 100 });

        expect(response.status).toBe(200);
        expect(calls()).toBe(3);
        expect(delays).toEqual([100, 200]);
    });

    it('logs every retry with reason and delay', async () => {
        const log = new FakeLogger();
        const { fetchFn } = sequence(503, new Error('reset'), 200);

        await fetchWithRetry(fetchFn, 'https://example.org/x', { ...options, baseDelayMs: 100, log, source: 'osd' });

        expect(log.messages('warn')).toEqual([
            '[osd] https://example.org/x answered 503; retry 1/3 in 100 ms',
            '[osd] https://example.org/x reset; retry 2/3 in 200 ms',
        ]);
    });

    it('returns non-retryable responses immediately', async () => {
        const { fetchFn, calls } = sequence(404);

        expect((await fetchWithRetry(fetchFn, 'https://example.org', options)).status).toBe(404);
        expect(calls()).toBe(1);
    });

    it('gives up after the last attempt', async () => {
        const { fetchFn, calls } = sequence(new Error('down'));

        await expect(fetchWithRetry(fetchFn, 'https://example.org', { ...options, attempts: 3 })).rejects.toThrow('down');
        expect(calls()).toBe(3);
    });

    it('returns the last retryable response after the last attempt', async () => {
        const { fetchFn } = sequence(429);

        expect((await fetchWithRetry(fetchFn, 'https://example.org', { ...options, attempts: 2 })).status).toBe(429);
    });
});
