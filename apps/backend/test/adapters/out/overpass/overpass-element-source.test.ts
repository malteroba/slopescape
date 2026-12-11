import { describe, expect, it } from 'vitest';
import type { FetchFn } from '@/adapters/out/http/retrying-fetch';
import {
    MIN_RATE_LIMIT_PAUSE_MS,
    OverpassElementSource,
    overpassQuery,
    parseRetryAfterMs,
} from '@/adapters/out/overpass/overpass-element-source';
import { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';

const BBOX = BoundingBox.create(9.8, 47.2, 9.9, 47.3);
const SELECTORS = [
    { types: ['way', 'relation'] as const, key: 'building' },
    { types: ['node'] as const, key: 'aerialway', value: 'station' },
];
const MAIN = 'https://main.test/api/interpreter';
const MIRROR = 'https://mirror.test/api/interpreter';

interface Setup {
    source: OverpassElementSource;
    requests: { url: string; init?: RequestInit; atMs: number }[];
    sleeps: number[];
    /** Endpoint hosts in request order. */
    hosts: () => string[];
}

/** Fake clock: `sleep` advances the time, so waits are observable without real delays. */
const setup = (respond: (endpoint: string) => Promise<Response>, urls: readonly string[] = [MAIN]): Setup => {
    let nowMs = 1_000_000;
    const requests: Setup['requests'] = [];
    const sleeps: number[] = [];
    const fetchFn: FetchFn = async (url, init) => {
        requests.push({ url, init, atMs: nowMs });
        return respond(url.split('?')[0] ?? url);
    };
    const source = new OverpassElementSource({
        urls,
        userAgent: 'test-agent',
        fetchFn,
        sleep: async (ms) => {
            sleeps.push(ms);
            nowMs += ms;
        },
        now: () => nowMs,
        random: () => 0.5,
    });
    return { source, requests, sleeps, hosts: () => requests.map((r) => new URL(r.url).host) };
};

const ok = async (): Promise<Response> => Response.json({ elements: [] });
const status = (code: number, headers?: Record<string, string>) => async (): Promise<Response> =>
    new Response(null, { status: code, ...(headers && { headers }) });

describe('overpassQuery', () => {
    it('selects every type of every selector in the box with geometry', () => {
        expect(overpassQuery(BBOX, SELECTORS, 30)).toBe(
            '[out:json][timeout:30];(way["building"](47.2,9.8,47.3,9.9);relation["building"](47.2,9.8,47.3,9.9);' +
                'node["aerialway"="station"](47.2,9.8,47.3,9.9););out geom;'
        );
    });
});

describe('OverpassElementSource', () => {
    it('maps nodes, ways and relations', async () => {
        const { source, requests } = setup(async () =>
            Response.json({
                elements: [
                    { type: 'node', id: 1, lat: 47.25, lon: 9.85, tags: { aerialway: 'station' } },
                    { type: 'way', id: 2, geometry: [{ lat: 47.2, lon: 9.8 }, null, { lat: 47.21, lon: 9.81 }], tags: { building: 'yes' } },
                    { type: 'relation', id: 3, members: [{ role: 'outer', geometry: [{ lat: 47.22, lon: 9.82 }] }] },
                    { type: 'area', id: 4 },
                ],
            })
        );

        const elements = await source.fetch(BBOX, SELECTORS);

        expect(elements).toEqual([
            { type: 'node', id: 1, tags: { aerialway: 'station' }, position: [9.85, 47.25] },
            {
                type: 'way',
                id: 2,
                tags: { building: 'yes' },
                geometry: [
                    [9.8, 47.2],
                    [9.81, 47.21],
                ],
            },
            { type: 'relation', id: 3, tags: {}, members: [{ role: 'outer', geometry: [[9.82, 47.22]] }] },
        ]);
        expect(requests[0]?.url).toContain(`${MAIN}?data=`);
        expect(new Headers(requests[0]?.init?.headers).get('User-Agent')).toBe('test-agent');
    });

    it.each([502, 503, 504])('retries the same endpoint with backoff after %i', async (code) => {
        let calls = 0;
        const { source, sleeps } = setup(async () => (++calls <= 2 ? status(code)() : ok()));

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([]);
        expect(calls).toBe(3);
        expect(sleeps).toEqual([2_000, 5_000]);
    });

    it('switches to the next mirror once the backoff is used up', async () => {
        const { source, hosts, sleeps } = setup((endpoint) => (endpoint === MAIN ? status(504)() : ok()), [MAIN, MIRROR]);

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([]);
        expect(hosts()).toEqual(['main.test', 'main.test', 'main.test', 'main.test', 'mirror.test']);
        expect(sleeps).toEqual([2_000, 5_000, 15_000]);
    });

    it.each([
        ['is not reachable', async () => Promise.reject(new TypeError('fetch failed'))],
        ['answers an HTML error page', async () => new Response('<html>runtime error</html>', { status: 200 })],
        ['reports a runtime error', async () => Response.json({ elements: [], remark: 'runtime error: Query timed out' })],
    ])('switches to the next mirror at once when the endpoint %s', async (_, broken) => {
        const { source, hosts, sleeps } = setup((endpoint) => (endpoint === MAIN ? broken() : ok()), [MAIN, MIRROR]);

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([]);
        expect(hosts()).toEqual(['main.test', 'mirror.test']);
        expect(sleeps).toEqual([]);
    });

    it('uses a mirror while the main instance pauses after a 429', async () => {
        let mainCalls = 0;
        const { source, hosts } = setup((endpoint) => (endpoint === MAIN && ++mainCalls === 1 ? status(429)() : ok()), [MAIN, MIRROR]);

        await source.fetch(BBOX, SELECTORS);
        await source.fetch(BBOX, SELECTORS);

        expect(hosts()).toEqual(['main.test', 'mirror.test', 'mirror.test']);
    });

    it('waits at least 30 s before asking a rate-limited endpoint again', async () => {
        let calls = 0;
        const { source, requests, sleeps } = setup(async () => (++calls === 1 ? status(429, { 'Retry-After': '2' })() : ok()));

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([]);
        expect(sleeps).toEqual([MIN_RATE_LIMIT_PAUSE_MS]);
        expect((requests[1]?.atMs ?? 0) - (requests[0]?.atMs ?? 0)).toBe(30_000);
    });

    it('honours a Retry-After longer than 30 s', async () => {
        let calls = 0;
        const { source, sleeps } = setup(async () => (++calls === 1 ? status(429, { 'Retry-After': '45' })() : ok()));

        await source.fetch(BBOX, SELECTORS);

        expect(sleeps).toEqual([45_000]);
    });

    it('gives up without asking when rate-limited endpoints pause too long', async () => {
        const { source, requests } = setup(status(429, { 'Retry-After': '600' }));

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
        expect(requests).toHaveLength(1);
    });

    it('does not ask a mirror for a query the main instance refused', async () => {
        const { source, hosts } = setup((endpoint) => (endpoint === MAIN ? status(400)() : ok()), [MAIN, MIRROR]);

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
        expect(hosts()).toEqual(['main.test']);
    });

    it('runs one query at a time', async () => {
        let running = 0;
        let maxRunning = 0;
        const { source } = setup(async () => {
            maxRunning = Math.max(maxRunning, ++running);
            await new Promise((resolve) => setTimeout(resolve, 1));
            running--;
            return ok();
        });

        await Promise.all(Array.from({ length: 5 }, () => source.fetch(BBOX, SELECTORS)));

        expect(maxRunning).toBe(1);
    });

    it.each([
        ['an error status', async () => new Response('bad', { status: 400 })],
        ['a runtime error remark', async () => Response.json({ elements: [], remark: 'runtime error: Query timed out' })],
        ['an unexpected body', async () => Response.json({ foo: 1 })],
        ['a network error', async () => Promise.reject(new TypeError('fetch failed'))],
        ['a persistent 503', status(503)],
    ])('throws LayerUnavailableError on %s', async (_, respond) => {
        const { source } = setup(respond, [MAIN, MIRROR]);

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
    });
});

describe('parseRetryAfterMs', () => {
    it.each<[string | null, number | undefined]>([
        [null, undefined],
        ['120', 120_000],
        ['Thu, 01 Jan 1970 00:01:00 GMT', 50_000],
        ['Thu, 01 Jan 1970 00:00:00 GMT', 0],
        ['soon', undefined],
    ])('parses %s', (header, expected) => {
        expect(parseRetryAfterMs(header, 10_000)).toBe(expected);
    });
});
