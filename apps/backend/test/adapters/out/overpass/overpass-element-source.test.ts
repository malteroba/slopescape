import { describe, expect, it, vi } from 'vitest';
import type { FetchFn } from '@/adapters/out/http/retrying-fetch';
import {
    MIN_RATE_LIMIT_PAUSE_MS,
    OverpassElementSource,
    overpassQuery,
    parseRetryAfterMs,
    parseSlotWaitMs,
    statusUrlOf,
} from '@/adapters/out/overpass/overpass-element-source';
import { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';

const BBOX = BoundingBox.create(9.8, 47.2, 9.9, 47.3);
const SELECTORS = [
    { types: ['way', 'relation'] as const, key: 'building' },
    { types: ['node'] as const, key: 'aerialway', value: 'station' },
];
const MAIN = 'https://main.test/api/interpreter';
const MIRROR = 'https://mirror.test/api/interpreter';

const FREE = 'Connected as: 1\nRate limit: 2\n2 slots available now.\n';

interface Setup {
    source: OverpassElementSource;
    /** Queries to the interpreter endpoints. */
    requests: { url: string; init?: RequestInit; atMs: number }[];
    /** Requests to `/api/status`. */
    statusRequests: { url: string; atMs: number }[];
    sleeps: number[];
    log: FakeLogger;
    /** Endpoint hosts in request order. */
    hosts: () => string[];
}

/** Fake clock: `sleep` advances the time, so waits are observable without real delays. */
const setup = (
    respond: (endpoint: string) => Promise<Response>,
    urls: readonly string[] = [MAIN],
    status: (statusUrl: string) => Promise<Response> = async () => new Response(FREE)
): Setup => {
    let nowMs = 1_000_000;
    const requests: Setup['requests'] = [];
    const statusRequests: Setup['statusRequests'] = [];
    const sleeps: number[] = [];
    const log = new FakeLogger();
    const fetchFn: FetchFn = async (url, init) => {
        if (url.endsWith('/api/status')) {
            statusRequests.push({ url, atMs: nowMs });
            return status(url);
        }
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
        log,
    });
    return { source, requests, statusRequests, sleeps, log, hosts: () => requests.map((r) => new URL(r.url).host) };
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

    it('maps relation members with their type, id and node positions', async () => {
        const { source } = setup(async () =>
            Response.json({
                elements: [
                    {
                        type: 'relation',
                        id: 5,
                        tags: { type: 'route', route: 'bus' },
                        members: [
                            { type: 'node', ref: 6, role: 'platform', lat: 47.25, lon: 9.85 },
                            {
                                type: 'way',
                                ref: 7,
                                role: '',
                                geometry: [
                                    { lat: 47.2, lon: 9.8 },
                                    { lat: 47.21, lon: 9.81 },
                                ],
                            },
                        ],
                    },
                ],
            })
        );

        expect(await source.fetch(BBOX, SELECTORS)).toEqual([
            {
                type: 'relation',
                id: 5,
                tags: { type: 'route', route: 'bus' },
                members: [
                    { type: 'node', ref: 6, role: 'platform', geometry: [[9.85, 47.25]] },
                    {
                        type: 'way',
                        ref: 7,
                        role: '',
                        geometry: [
                            [9.8, 47.2],
                            [9.81, 47.21],
                        ],
                    },
                ],
            },
        ]);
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

    it('logs requests, backoff delays and the switch to a mirror', async () => {
        let mainCalls = 0;
        const { source, log } = setup((endpoint) => (endpoint === MAIN && ++mainCalls === 1 ? status(504)() : ok()), [MAIN, MIRROR]);

        await source.fetch(BBOX, SELECTORS);

        expect(log.messages()).toEqual([
            expect.stringMatching(/^\[overpass\] GET https:\/\/main\.test\/api\/status → 200 /),
            expect.stringMatching(/^\[overpass\] GET https:\/\/main\.test\/api\/interpreter\?data=<\d+ chars> → 504 /),
            '[overpass] main.test answered 504; retry 1/3 in 2.0 s',
            expect.stringMatching(/^\[overpass\] GET https:\/\/main\.test\/api\/interpreter\?data=<\d+ chars> → 200 /),
        ]);
    });

    it('logs pauses after a 429 and the wait for a paused endpoint', async () => {
        let calls = 0;
        const { source, log } = setup(async () => (++calls === 1 ? status(429)() : ok()));

        await source.fetch(BBOX, SELECTORS);

        expect(log.messages('warn')).toEqual([
            expect.stringMatching(/→ 429 /),
            '[overpass] main.test answered 429; pausing it for 30.0 s',
            '[overpass] all endpoints left are paused; waiting 30.0 s for the next one',
        ]);
    });

    it('logs why a query failed', async () => {
        const { source, log } = setup(status(400));

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);
        expect(log.messages('error')).toEqual(['[overpass] query failed: Overpass API unavailable (main.test: answered 400).']);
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

    it('checks for a free slot before each query', async () => {
        const { source, requests, statusRequests } = setup(ok);

        await source.fetch(BBOX, SELECTORS);

        expect(statusRequests.map((r) => r.url)).toEqual(['https://main.test/api/status']);
        expect(requests).toHaveLength(1);
    });

    it('waits for the next free slot instead of risking a 429', async () => {
        let checks = 0;
        const busy = 'Rate limit: 2\nSlot available after: 2026-12-12T10:00:20Z, in 20 seconds.\n';
        const { source, requests, sleeps } = setup(ok, [MAIN], async () => new Response(++checks === 1 ? busy : FREE));

        await source.fetch(BBOX, SELECTORS);

        expect(sleeps).toEqual([21_000]);
        expect(requests).toHaveLength(1);
    });

    it('uses a mirror while the main instance has no free slot', async () => {
        const busy = 'Rate limit: 2\nSlot available after: 2026-12-12T10:00:20Z, in 20 seconds.\n';
        const { source, hosts, sleeps } = setup(ok, [MAIN, MIRROR], async (url) => new Response(url.includes('main') ? busy : FREE));

        await source.fetch(BBOX, SELECTORS);

        expect(hosts()).toEqual(['mirror.test']);
        expect(sleeps).toEqual([]);
    });

    it.each([
        ['is missing', async () => new Response(null, { status: 404 })],
        ['is not reachable', async () => Promise.reject(new TypeError('fetch failed'))],
        ['is unreadable', async () => new Response('<html></html>')],
    ])('queries anyway when the status page %s', async (_, status) => {
        const { source, requests } = setup(ok, [MAIN], status);

        await source.fetch(BBOX, SELECTORS);

        expect(requests).toHaveLength(1);
    });

    it('runs one request at a time, status checks included', async () => {
        let running = 0;
        let maxRunning = 0;
        const slow = async <T>(value: () => T): Promise<T> => {
            maxRunning = Math.max(maxRunning, ++running);
            await new Promise((resolve) => setTimeout(resolve, 1));
            running--;
            return value();
        };
        const { source } = setup(
            () => slow(() => Response.json({ elements: [] })),
            [MAIN],
            () => slow(() => new Response(FREE))
        );

        await Promise.all(Array.from({ length: 5 }, () => source.fetch(BBOX, SELECTORS)));

        expect(maxRunning).toBe(1);
    });

    it('reports queued and running queries, paused endpoints and counts', async () => {
        const pending: (() => void)[] = [];
        const release = async (): Promise<void> => {
            await vi.waitFor(() => expect(pending).toHaveLength(1));
            pending.pop()?.();
        };
        let mainCalls = 0;
        const { source } = setup(
            (endpoint) => {
                if (endpoint === MAIN && ++mainCalls === 1) return status(429)();
                return new Promise((resolve) => pending.push(() => resolve(Response.json({ elements: [] }))));
            },
            [MAIN, MIRROR]
        );

        const first = source.fetch(BBOX, SELECTORS);
        const second = source.fetch(BBOX, SELECTORS);
        await vi.waitFor(() => expect(source.status().running?.endpoint).toBe('mirror.test'));

        expect(source.status()).toEqual({
            queued: 1,
            running: { startedAt: expect.any(Number), endpoint: 'mirror.test' },
            pausedEndpoints: [{ endpoint: 'main.test', until: expect.any(Number), reason: 'answered 429' }],
            completed: 0,
            failed: 0,
        });
        await release();
        await first;
        await release();
        await second;
        expect(source.status()).toMatchObject({ queued: 0, running: undefined, completed: 2, failed: 0 });
    });

    it('counts failed queries', async () => {
        const { source } = setup(status(400));

        await expect(source.fetch(BBOX, SELECTORS)).rejects.toBeInstanceOf(LayerUnavailableError);

        expect(source.status()).toMatchObject({ completed: 0, failed: 1 });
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

describe('statusUrlOf', () => {
    it.each<[string, string | undefined]>([
        ['https://overpass-api.de/api/interpreter', 'https://overpass-api.de/api/status'],
        ['https://example.org/overpass/interpreter/', 'https://example.org/overpass/status'],
        ['https://example.org/query', undefined],
    ])('%s → %s', (url, expected) => {
        expect(statusUrlOf(url)).toBe(expected);
    });
});

describe('parseSlotWaitMs', () => {
    it.each<[string, string, number | undefined]>([
        ['a free slot', 'Rate limit: 2\n1 slot available now.\n', 0],
        ['no rate limit', 'Rate limit: 0\n', 0],
        [
            'the earliest busy slot plus a margin',
            'Rate limit: 2\nSlot available after: 2026-12-12T10:01:00Z, in 60 seconds.\nSlot available after: 2026-12-12T10:00:12Z, in 12 seconds.\n',
            13_000,
        ],
        ['an overdue slot', 'Rate limit: 2\nSlot available after: 2026-12-12T10:00:00Z, in -3 seconds.\n', 1_000],
        ['neither', 'Rate limit: 2\n0 slots available now.\nCurrently running queries:\n', undefined],
    ])('reads %s', (_, status, expected) => {
        expect(parseSlotWaitMs(status)).toBe(expected);
    });
});
