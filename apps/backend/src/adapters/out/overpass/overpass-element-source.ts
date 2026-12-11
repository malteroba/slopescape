import { z } from 'zod';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { LonLat, OsmElement, OsmSelector } from '@/domain/osm-element';
import { type FetchFn, fetchWithRetry } from '../http/retrying-fetch';

export interface OverpassOptions {
    /** Interpreter endpoint, e.g. `https://overpass-api.de/api/interpreter`. */
    url: string;
    userAgent: string;
    fetchFn?: FetchFn;
    /** Server-side query timeout in seconds. */
    queryTimeoutS?: number;
    sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_QUERY_TIMEOUT_S = 50;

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

/**
 * OSM elements from an Overpass API instance (`specs/05-data-sources.md`). Results are not cached here; the
 * layer use case caches the derived features.
 */
export class OverpassElementSource implements OsmElementSource {
    readonly attribution = '© OpenStreetMap contributors (ODbL)';
    private readonly fetchFn: FetchFn;

    constructor(private readonly options: OverpassOptions) {
        const fetchFn = options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init));
        this.fetchFn = (input, init) => fetchFn(input, { ...init, headers: { 'User-Agent': options.userAgent } });
    }

    async fetch(bbox: BoundingBox, selectors: readonly OsmSelector[]): Promise<OsmElement[]> {
        const timeoutS = this.options.queryTimeoutS ?? DEFAULT_QUERY_TIMEOUT_S;
        const url = `${this.options.url}?data=${encodeURIComponent(overpassQuery(bbox, selectors, timeoutS))}`;
        let body: unknown;
        try {
            const response = await fetchWithRetry(this.fetchFn, url, {
                timeoutMs: (timeoutS + 10) * 1000,
                ...(this.options.sleep && { sleep: this.options.sleep }),
            });
            if (!response.ok) {
                await response.body?.cancel();
                throw new LayerUnavailableError(`Overpass API answered ${response.status}.`);
            }
            body = await response.json();
        } catch (error) {
            if (error instanceof LayerUnavailableError) throw error;
            throw new LayerUnavailableError(`Overpass API not reachable: ${error instanceof Error ? error.message : String(error)}`);
        }
        const parsed = responseSchema.safeParse(body);
        if (!parsed.success) throw new LayerUnavailableError('Unexpected Overpass API response.');
        // Overpass reports timeouts and memory exhaustion as a remark next to partial results
        if (parsed.data.remark?.includes('error')) throw new LayerUnavailableError(`Overpass API: ${parsed.data.remark}`);
        return parsed.data.elements.flatMap(toElement);
    }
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
