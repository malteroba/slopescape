import { z } from 'zod';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { LonLat, OsmElement, OsmSelector } from '@/domain/osm-element';
import { ConcurrencyLimiter } from '../http/concurrency-limiter';
import type { FetchFn } from '../http/retrying-fetch';

export interface OverpassOptions {
    /** Interpreter endpoints in order of preference: the main instance first, then mirrors. */
    urls: readonly string[];
    userAgent: string;
    fetchFn?: FetchFn;
    /** Server-side query timeout in seconds. */
    queryTimeoutS?: number;
    /** Queries running at the same time over all endpoints (default 1; usage policy allows at most 2). */
    maxConcurrent?: number;
    sleep?: (ms: number) => Promise<void>;
    /** Current time in epoch milliseconds. */
    now?: () => number;
    random?: () => number;
}

const DEFAULT_QUERY_TIMEOUT_S = 50;
const DEFAULT_MAX_CONCURRENT = 1;
/** Backoff before asking the same endpoint again after 502/503/504; afterwards the next mirror is used. */
const BUSY_RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;
const BUSY_STATUS = new Set([502, 503, 504]);
/** An endpoint that answered 429 is not asked again for at least this long (or its `Retry-After`). */
export const MIN_RATE_LIMIT_PAUSE_MS = 30_000;
/** Longest a query waits in total for rate-limited endpoints before it gives up. */
const MAX_RATE_LIMIT_WAIT_MS = 120_000;

const tagsSchema = z.record(z.string(), z.string()).default({});
const pointSchema = z.object({ lat: z.number(), lon: z.number() });
// `null` marks nodes of a way outside the query box when only part of it is returned
const geometrySchema = z.array(pointSchema.nullable()).default([]);

const elementSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('node'), id: z.number(), lat: z.number(), lon: z.number(), tags: tagsSchema }),
    z.object({ type: z.literal('way'), id: z.number(), geometry: geometrySchema, tags: tagsSchema }),
    z.object({
        type: z.literal('relation'),
        id: z.number(),
        tags: tagsSchema,
        members: z.array(z.object({ role: z.string(), geometry: geometrySchema })).default([]),
    }),
]);

const responseSchema = z.object({ elements: z.array(z.unknown()), remark: z.string().optional() });

/** Overpass QL query selecting all elements of the selectors in the box with their geometry. */
export function overpassQuery(bbox: BoundingBox, selectors: readonly OsmSelector[], timeoutS = DEFAULT_QUERY_TIMEOUT_S): string {
    const box = `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}`;
    const statements = selectors.flatMap(({ types, key, value }) => {
        const filter = value === undefined ? `[${quote(key)}]` : `[${quote(key)}=${quote(value)}]`;
        return types.map((type) => `${type}${filter}(${box});`);
    });
    return `[out:json][timeout:${timeoutS}];(${statements.join('')});out geom;`;
}

const quote = (s: string): string => JSON.stringify(s);

type Attempt =
    | { kind: 'ok'; elements: OsmElement[] }
    /** 429: the endpoint pauses, other endpoints are tried. */
    | { kind: 'rate-limited'; reason: string }
    /** 502/503/504: the same endpoint is asked again after a backoff. */
    | { kind: 'busy'; reason: string }
    /** Endpoint down or broken: the next mirror is tried. */
    | { kind: 'failed'; reason: string }
    /** The query itself was refused; no mirror will answer differently. */
    | { kind: 'rejected'; reason: string };

/**
 * OSM elements from the Overpass API and its mirrors (`specs/05-data-sources.md`, NFR-RESIL-001): at most
 * `maxConcurrent` queries at a time, a pause of at least 30 s for an endpoint after a 429, backoff on
 * 502/503/504 and then the next mirror. Results are not cached here; the layer use case caches the derived
 * features.
 */
export class OverpassElementSource implements OsmElementSource {
    readonly attribution = '© OpenStreetMap contributors (ODbL)';
    private readonly fetchFn: FetchFn;
    private readonly limiter: ConcurrencyLimiter;
    private readonly sleep: (ms: number) => Promise<void>;
    private readonly now: () => number;
    private readonly random: () => number;
    /** Epoch milliseconds until which an endpoint must not be asked after a 429. */
    private readonly pausedUntil = new Map<string, number>();

    constructor(private readonly options: OverpassOptions) {
        if (options.urls.length === 0) throw new Error('At least one Overpass endpoint is required.');
        const fetchFn = options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init));
        this.fetchFn = (input, init) => fetchFn(input, { ...init, headers: { 'User-Agent': options.userAgent } });
        this.limiter = new ConcurrencyLimiter(options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
        this.sleep = options.sleep ?? ((ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)));
        this.now = options.now ?? Date.now;
        this.random = options.random ?? Math.random;
    }

    async fetch(bbox: BoundingBox, selectors: readonly OsmSelector[]): Promise<OsmElement[]> {
        const timeoutS = this.options.queryTimeoutS ?? DEFAULT_QUERY_TIMEOUT_S;
        const query = overpassQuery(bbox, selectors, timeoutS);
        return this.limiter.run(() => this.query(query, (timeoutS + 10) * 1000));
    }

    private async query(query: string, timeoutMs: number): Promise<OsmElement[]> {
        const failures: string[] = [];
        const exhausted = new Set<string>();
        let waitedMs = 0;
        for (;;) {
            for (const url of this.options.urls) {
                if (exhausted.has(url) || this.isPaused(url)) continue;
                const result = await this.askEndpoint(url, query, timeoutMs);
                if (result.kind === 'ok') return result.elements;
                failures.push(`${new URL(url).host}: ${result.reason}`);
                if (result.kind === 'rejected') throw unavailable(failures);
                if (result.kind !== 'rate-limited') exhausted.add(url);
            }
            // every endpoint left is paused after a 429: wait for the first one instead of asking it early
            const resumesAt = Math.min(
                ...this.options.urls.filter((url) => !exhausted.has(url)).map((url) => this.pausedUntil.get(url) ?? 0)
            );
            if (!Number.isFinite(resumesAt)) throw unavailable(failures);
            const waitMs = Math.max(0, resumesAt - this.now());
            if (waitedMs + waitMs > MAX_RATE_LIMIT_WAIT_MS) throw unavailable([...failures, 'all endpoints rate limited']);
            await this.sleep(waitMs);
            waitedMs += waitMs;
        }
    }

    private isPaused(url: string): boolean {
        return (this.pausedUntil.get(url) ?? 0) > this.now();
    }

    /** Asks one endpoint, retrying it with backoff while it is busy. */
    private async askEndpoint(url: string, query: string, timeoutMs: number): Promise<Attempt> {
        for (let retry = 0; ; retry++) {
            const result = await this.attempt(url, query, timeoutMs);
            const delayMs = BUSY_RETRY_DELAYS_MS[retry];
            if (result.kind !== 'busy' || delayMs === undefined) return result;
            await this.sleep(delayMs * (0.5 + this.random()));
        }
    }

    private async attempt(url: string, query: string, timeoutMs: number): Promise<Attempt> {
        let response: Response;
        try {
            response = await this.fetchFn(`${url}?data=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(timeoutMs) });
        } catch (error) {
            return { kind: 'failed', reason: `not reachable (${error instanceof Error ? error.message : String(error)})` };
        }
        if (!response.ok) {
            await response.body?.cancel();
            const reason = `answered ${response.status}`;
            if (response.status === 429) {
                const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'), this.now()) ?? 0;
                this.pausedUntil.set(url, this.now() + Math.max(MIN_RATE_LIMIT_PAUSE_MS, retryAfterMs));
                return { kind: 'rate-limited', reason };
            }
            if (BUSY_STATUS.has(response.status)) return { kind: 'busy', reason };
            return { kind: response.status >= 500 ? 'failed' : 'rejected', reason };
        }
        let body: unknown;
        try {
            body = await response.json();
        } catch {
            // broken instances answer 200 with an HTML error page
            return { kind: 'failed', reason: 'answered no JSON' };
        }
        const parsed = responseSchema.safeParse(body);
        if (!parsed.success) return { kind: 'failed', reason: 'unexpected response' };
        // Overpass reports timeouts and memory exhaustion as a remark next to partial results
        if (parsed.data.remark?.includes('error')) return { kind: 'failed', reason: parsed.data.remark };
        return { kind: 'ok', elements: parsed.data.elements.flatMap(toElement) };
    }
}

const unavailable = (failures: readonly string[]): LayerUnavailableError =>
    new LayerUnavailableError(`Overpass API unavailable (${failures.join('; ')}).`);

/** `Retry-After` as delay seconds or HTTP date (RFC 9110). */
export function parseRetryAfterMs(header: string | null, nowMs: number): number | undefined {
    if (header === null) return undefined;
    const value = header.trim();
    if (/^\d+$/.test(value)) return Number(value) * 1000;
    const date = Date.parse(value);
    return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

function toElement(raw: unknown): OsmElement[] {
    const parsed = elementSchema.safeParse(raw);
    if (!parsed.success) return [];
    const element = parsed.data;
    switch (element.type) {
        case 'node':
            return [{ type: 'node', id: element.id, tags: element.tags, position: [element.lon, element.lat] }];
        case 'way':
            return [{ type: 'way', id: element.id, tags: element.tags, geometry: toLine(element.geometry) }];
        case 'relation':
            return [
                {
                    type: 'relation',
                    id: element.id,
                    tags: element.tags,
                    members: element.members.map((member) => ({ role: member.role, geometry: toLine(member.geometry) })),
                },
            ];
    }
}

/** Coordinates of a way; a way cut by the query box loses its closing point and is no ring anymore. */
const toLine = (points: readonly (z.infer<typeof pointSchema> | null)[]): LonLat[] =>
    points.flatMap((point) => (point ? [[point.lon, point.lat] as const] : []));
