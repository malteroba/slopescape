import { z } from 'zod';
import type { Logger } from '@/application/ports/logger';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { OsmQueryMonitor, OsmQueryStatus } from '@/application/ports/osm-query-monitor';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { LonLat, OsmElement, OsmSelector } from '@/domain/osm-element';
import { loggingFetch } from '../http/logging-fetch';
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
    /** Requests, waits and endpoint switches. */
    log: Logger;
}

const LOG_SOURCE = 'overpass';
const DEFAULT_QUERY_TIMEOUT_S = 50;
const DEFAULT_MAX_CONCURRENT = 1;
/** Backoff before asking the same endpoint again after 502/503/504; afterwards the next mirror is used. */
const BUSY_RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;
const BUSY_STATUS = new Set([502, 503, 504]);
/** An endpoint that answered 429 is not asked again for at least this long (or its `Retry-After`). */
export const MIN_RATE_LIMIT_PAUSE_MS = 30_000;
/** Longest a query waits in total for rate-limited endpoints before it gives up. */
const MAX_RATE_LIMIT_WAIT_MS = 120_000;
const STATUS_TIMEOUT_MS = 10_000;
/** Added to the slot time `/api/status` reports, so the query does not arrive a moment too early. */
const SLOT_MARGIN_MS = 1_000;

const tagsSchema = z.record(z.string(), z.string()).default({});
const pointSchema = z.object({ lat: z.number(), lon: z.number() });
// `null` marks nodes of a way outside the query box when only part of it is returned
const geometrySchema = z.array(pointSchema.nullable()).default([]);

// `out geom` gives node members their position and way members their line
const memberSchema = z.object({
    type: z.enum(['node', 'way', 'relation']).optional(),
    ref: z.number().optional(),
    role: z.string(),
    lat: z.number().optional(),
    lon: z.number().optional(),
    geometry: geometrySchema,
});

const elementSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('node'), id: z.number(), lat: z.number(), lon: z.number(), tags: tagsSchema }),
    z.object({ type: z.literal('way'), id: z.number(), geometry: geometrySchema, tags: tagsSchema }),
    z.object({
        type: z.literal('relation'),
        id: z.number(),
        tags: tagsSchema,
        members: z.array(memberSchema).default([]),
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
 * `maxConcurrent` queries at a time, a slot check via `/api/status` before each query, a pause of at least
 * 30 s for an endpoint after a 429, backoff on 502/503/504 and then the next mirror. Results are not cached
 * here; the layer use case caches them.
 */
export class OverpassElementSource implements OsmElementSource, OsmQueryMonitor {
    readonly attribution = '© OpenStreetMap contributors (ODbL)';
    private readonly fetchFn: FetchFn;
    private readonly log: Logger;
    private readonly limiter: ConcurrencyLimiter;
    private readonly sleep: (ms: number) => Promise<void>;
    private readonly now: () => number;
    private readonly random: () => number;
    /** Epoch milliseconds until which an endpoint must not be asked after a 429. */
    private readonly pausedUntil = new Map<string, number>();
    /** Why an endpoint is paused, for the status. */
    private readonly pauseReasons = new Map<string, string>();
    /** The query being run; `endpoint` is the host asked at the moment. */
    private running: { startedAt: number; endpoint: string | undefined } | undefined;
    private completed = 0;
    private failed = 0;

    constructor(private readonly options: OverpassOptions) {
        if (options.urls.length === 0) throw new Error('At least one Overpass endpoint is required.');
        this.log = options.log;
        const fetchFn = loggingFetch(options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init)), this.log, LOG_SOURCE);
        this.fetchFn = (input, init) => fetchFn(input, { ...init, headers: { 'User-Agent': options.userAgent } });
        this.limiter = new ConcurrencyLimiter(options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
        this.sleep = options.sleep ?? ((ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)));
        this.now = options.now ?? Date.now;
        this.random = options.random ?? Math.random;
    }

    async fetch(bbox: BoundingBox, selectors: readonly OsmSelector[]): Promise<OsmElement[]> {
        const timeoutS = this.options.queryTimeoutS ?? DEFAULT_QUERY_TIMEOUT_S;
        const query = overpassQuery(bbox, selectors, timeoutS);
        try {
            const elements = await this.limiter.run(async () => {
                this.running = { startedAt: this.now(), endpoint: undefined };
                try {
                    return await this.query(query, (timeoutS + 10) * 1000);
                } finally {
                    this.running = undefined;
                }
            });
            this.completed++;
            return elements;
        } catch (error) {
            this.failed++;
            const message = error instanceof Error ? error.message : String(error);
            this.log.error(`[${LOG_SOURCE}] query failed: ${message}`, { source: LOG_SOURCE, error: message });
            throw error;
        }
    }

    status(): OsmQueryStatus {
        const now = this.now();
        return {
            queued: this.limiter.pending,
            running: this.running && { ...this.running },
            pausedEndpoints: this.options.urls.flatMap((url) => {
                const until = this.pausedUntil.get(url) ?? 0;
                return until > now ? [{ endpoint: hostOf(url), until, reason: this.pauseReasons.get(url) ?? 'paused' }] : [];
            }),
            completed: this.completed,
            failed: this.failed,
        };
    }

    private async query(query: string, timeoutMs: number): Promise<OsmElement[]> {
        const failures: string[] = [];
        const exhausted = new Set<string>();
        let waitedMs = 0;
        for (;;) {
            for (const url of this.options.urls) {
                if (exhausted.has(url) || this.isPaused(url)) continue;
                if (this.running) this.running.endpoint = hostOf(url);
                await this.checkSlot(url);
                if (this.isPaused(url)) continue;
                const result = await this.askEndpoint(url, query, timeoutMs);
                if (result.kind === 'ok') return result.elements;
                failures.push(`${hostOf(url)}: ${result.reason}`);
                if (result.kind === 'rejected') throw unavailable(failures);
                if (result.kind !== 'rate-limited') {
                    exhausted.add(url);
                    this.log.warn(`[${LOG_SOURCE}] ${hostOf(url)} ${result.reason}; not asking it again for this query`, {
                        source: LOG_SOURCE,
                        endpoint: hostOf(url),
                        reason: result.reason,
                    });
                }
            }
            // every endpoint left is paused after a 429: wait for the first one instead of asking it early
            const resumesAt = Math.min(
                ...this.options.urls.filter((url) => !exhausted.has(url)).map((url) => this.pausedUntil.get(url) ?? 0)
            );
            if (!Number.isFinite(resumesAt)) throw unavailable(failures);
            const waitMs = Math.max(0, resumesAt - this.now());
            if (waitedMs + waitMs > MAX_RATE_LIMIT_WAIT_MS) throw unavailable([...failures, 'all endpoints rate limited']);
            this.log.warn(`[${LOG_SOURCE}] all endpoints left are paused; waiting ${seconds(waitMs)} for the next one`, {
                source: LOG_SOURCE,
                waitMs,
            });
            if (this.running) this.running.endpoint = undefined;
            await this.sleep(waitMs);
            waitedMs += waitMs;
        }
    }

    /** Pauses the endpoint for at least `pauseMs` (a longer pause already set is kept). */
    private pause(url: string, pauseMs: number, reason: string): void {
        const until = Math.max(this.pausedUntil.get(url) ?? 0, this.now() + pauseMs);
        this.pausedUntil.set(url, until);
        this.pauseReasons.set(url, reason);
        this.log.warn(`[${LOG_SOURCE}] ${hostOf(url)} ${reason}; pausing it for ${seconds(until - this.now())}`, {
            source: LOG_SOURCE,
            endpoint: hostOf(url),
            reason,
            pauseMs: until - this.now(),
        });
    }

    private isPaused(url: string): boolean {
        return (this.pausedUntil.get(url) ?? 0) > this.now();
    }

    /**
     * Asks the endpoint's `/api/status` whether a query slot is free and pauses the endpoint until the next
     * free slot otherwise. An endpoint without a readable status is asked anyway (429 handling still applies).
     */
    private async checkSlot(url: string): Promise<void> {
        const statusUrl = statusUrlOf(url);
        if (statusUrl === undefined) return;
        let text: string;
        try {
            const response = await this.fetchFn(statusUrl, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
            if (!response.ok) {
                await response.body?.cancel();
                return;
            }
            text = await response.text();
        } catch {
            return;
        }
        const waitMs = parseSlotWaitMs(text);
        if (waitMs !== undefined && waitMs > 0) this.pause(url, waitMs, 'has no free query slot');
    }

    /** Asks one endpoint, retrying it with backoff while it is busy. */
    private async askEndpoint(url: string, query: string, timeoutMs: number): Promise<Attempt> {
        for (let retry = 0; ; retry++) {
            const result = await this.attempt(url, query, timeoutMs);
            const delayMs = BUSY_RETRY_DELAYS_MS[retry];
            if (result.kind !== 'busy' || delayMs === undefined) return result;
            const waitMs = Math.round(delayMs * (0.5 + this.random()));
            this.log.warn(
                `[${LOG_SOURCE}] ${hostOf(url)} ${result.reason}; retry ${retry + 1}/${BUSY_RETRY_DELAYS_MS.length} in ${seconds(waitMs)}`,
                {
                    source: LOG_SOURCE,
                    endpoint: hostOf(url),
                    reason: result.reason,
                    attempt: retry + 1,
                    delayMs: waitMs,
                }
            );
            await this.sleep(waitMs);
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
                this.pause(url, Math.max(MIN_RATE_LIMIT_PAUSE_MS, retryAfterMs), reason);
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

const hostOf = (url: string): string => new URL(url).host;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

const unavailable = (failures: readonly string[]): LayerUnavailableError =>
    new LayerUnavailableError(`Overpass API unavailable (${failures.join('; ')}).`);

/** `…/api/status` for an `…/api/interpreter` endpoint; undefined for other paths. */
export function statusUrlOf(interpreterUrl: string): string | undefined {
    const url = new URL(interpreterUrl);
    if (!/\/interpreter\/?$/.test(url.pathname)) return undefined;
    url.pathname = url.pathname.replace(/\/interpreter\/?$/, '/status');
    return url.toString();
}

/**
 * Milliseconds until the next query slot is free, from an Overpass `/api/status` text: 0 if a slot is
 * free now or there is no rate limit, undefined if the text says neither (e.g. all slots busy with running
 * queries, or no Overpass status page).
 */
export function parseSlotWaitMs(status: string): number | undefined {
    if (/^Rate limit: 0\s*$/m.test(status) || /^[1-9]\d* slots? available now\./m.test(status)) return 0;
    const seconds = [...status.matchAll(/^Slot available after: \S+, in (-?\d+) seconds?\./gm)].map((m) => Number(m[1]));
    return seconds.length > 0 ? Math.max(0, Math.min(...seconds)) * 1000 + SLOT_MARGIN_MS : undefined;
}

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
                    members: element.members.map((member) => ({
                        ...(member.type !== undefined && { type: member.type }),
                        ...(member.ref !== undefined && { ref: member.ref }),
                        role: member.role,
                        geometry:
                            member.lat !== undefined && member.lon !== undefined ? [[member.lon, member.lat]] : toLine(member.geometry),
                    })),
                },
            ];
    }
}

/** Coordinates of a way; a way cut by the query box loses its closing point and is no ring anymore. */
const toLine = (points: readonly (z.infer<typeof pointSchema> | null)[]): LonLat[] =>
    points.flatMap((point) => (point ? [[point.lon, point.lat] as const] : []));
