import { describe, expect, it } from 'vitest';
import { loggingFetch, redactUrl } from '@/adapters/out/http/logging-fetch';
import { FakeLogger } from '~/fakes/fake-logger';

describe('redactUrl', () => {
    it.each([
        ['https://example.org/tiles/12/34/56.png', 'https://example.org/tiles/12/34/56.png'],
        ['https://api.overpass.ch/v1/a1b2c3d4e5f6a7b8c9d0e1f2/interpreter', 'https://api.overpass.ch/v1/***/interpreter'],
        ['https://example.org/tile?apikey=secret&x=1', 'https://example.org/tile?apikey=***&x=1'],
        [`https://example.org/api/interpreter?data=${'x'.repeat(150)}`, 'https://example.org/api/interpreter?data=<150 chars>'],
        ['not a url', 'not a url'],
    ])('%s → %s', (url, expected) => {
        expect(redactUrl(url)).toBe(expected);
    });
});

describe('loggingFetch', () => {
    it('logs the URL and status of successful requests as info', async () => {
        const log = new FakeLogger();
        const fetchFn = loggingFetch(async () => new Response('ok'), log, 'tiles');

        await fetchFn('https://example.org/a.png');

        expect(log.messages('info')).toEqual([expect.stringMatching(/^\[tiles\] GET https:\/\/example\.org\/a\.png → 200 \(\d+ ms\)$/)]);
    });

    it('passes the request details as fields', async () => {
        const log = new FakeLogger();
        const fetchFn = loggingFetch(async () => new Response('ok'), log, 'tiles');

        await fetchFn('https://example.org/a.png?apikey=secret');

        expect(log.entries[0]?.fields).toEqual({
            source: 'tiles',
            method: 'GET',
            url: 'https://example.org/a.png?apikey=***',
            status: 200,
            durationMs: expect.any(Number),
        });
    });

    it('logs error statuses as warnings and returns the response', async () => {
        const log = new FakeLogger();
        const fetchFn = loggingFetch(async () => new Response(null, { status: 429 }), log, 'tiles');

        const response = await fetchFn('https://example.org/a.png', { method: 'HEAD' });

        expect(response.status).toBe(429);
        expect(log.messages('warn')).toEqual([expect.stringMatching(/^\[tiles\] HEAD https:\/\/example\.org\/a\.png → 429 /)]);
    });

    it('logs network errors and rethrows them', async () => {
        const log = new FakeLogger();
        const fetchFn = loggingFetch(async () => Promise.reject(new TypeError('fetch failed')), log, 'tiles');

        await expect(fetchFn('https://example.org/a.png')).rejects.toThrow('fetch failed');
        expect(log.messages('warn')).toEqual([expect.stringMatching(/failed after \d+ ms: fetch failed$/)]);
    });
});
