import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import type { z } from 'zod';
import { loggingFetch } from '@/adapters/out/http/logging-fetch';
import { type FetchFn, type RetryOptions, fetchWithRetry } from '@/adapters/out/http/retrying-fetch';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { Logger } from '@/application/ports/logger';
import type {
    SkiDataBuild,
    SkiDataSource,
    UpstreamLift,
    UpstreamPlace,
    UpstreamRun,
    UpstreamSkiArea,
    UpstreamSkiFeature,
} from '@/application/ports/ski-data-source';
import type { GeoPoint } from '@/domain/bounding-box';
import { ExtentBuilder } from '@/domain/geo-extent';
import { websiteOf } from '@/domain/pois';
import type { SkiAreaStatistics } from '@/domain/ski-area';
import type { TrackPoint } from '@/domain/ski-connections';
import type { geometrySchema } from './open-ski-data-schemas';
import {
    type LiftFeature,
    type RunFeature,
    type SkiAreaFeature,
    liftFeatureSchema,
    metadataSchema,
    runFeatureSchema,
    skiAreaFeatureSchema,
} from './open-ski-data-schemas';

type FileName = 'ski_areas' | 'lifts' | 'runs';

export interface OpenSkiDataOptions {
    baseUrl?: string;
    fetchFn?: FetchFn;
    retry?: RetryOptions;
    /** Longest time without any data during a file download. */
    downloadTimeoutMs?: number;
    /** Share of features that may fail validation before the file is rejected as incompatible. */
    maxInvalidShare?: number;
    /** Requests and retries. */
    log: Logger;
}

const LOG_SOURCE = 'openskidata';

const SUPPORTED_FORMAT_MAJOR = '16';
const CACHE_PREFIX = 'openskidata';

/**
 * OpenSkiData GeoJSON exports (ADR-0008). Each file is downloaded once per build into the `BlobCache`
 * (gzip-compressed), so restarts do not download again (terms: at most once per day). Files are read
 * line by line: the exports contain one feature per line.
 */
export class OpenSkiDataGeoJsonSource implements SkiDataSource {
    readonly attribution = '© OpenStreetMap contributors, OpenSkiMap.org / OpenSkiData, Skimap.org';

    private readonly baseUrl: string;
    private readonly fetchFn: FetchFn;
    private readonly retry: RetryOptions;
    private readonly downloads = new Map<string, Promise<void>>();

    constructor(
        private readonly cache: BlobCache,
        private readonly options: OpenSkiDataOptions
    ) {
        this.baseUrl = (options.baseUrl ?? 'https://tiles.openskimap.org').replace(/\/$/, '');
        const { log } = options;
        this.fetchFn = loggingFetch(options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init)), log, LOG_SOURCE);
        this.retry = { log, source: LOG_SOURCE, ...options.retry };
    }

    async latestBuild(): Promise<SkiDataBuild> {
        const response = await fetchWithRetry(this.fetchFn, `${this.baseUrl}/metadata.json`, this.retry);
        if (!response.ok) throw new Error(`OpenSkiData metadata: HTTP ${response.status}`);
        const metadata = metadataSchema.parse(await response.json());
        const major = metadata.formatVersion.split('.')[0];
        if (major !== SUPPORTED_FORMAT_MAJOR) {
            throw new Error(`Unsupported OpenSkiData format ${metadata.formatVersion} (expected ${SUPPORTED_FORMAT_MAJOR}.x).`);
        }
        return { version: metadata.run.finishedAt };
    }

    async *skiAreas(build: SkiDataBuild): AsyncIterable<UpstreamSkiArea> {
        for await (const feature of this.features('ski_areas', build, skiAreaFeatureSchema)) {
            yield toSkiArea(feature);
        }
    }

    async *lifts(build: SkiDataBuild): AsyncIterable<UpstreamLift> {
        for await (const feature of this.features('lifts', build, liftFeatureSchema)) {
            yield toLift(feature);
        }
    }

    async *runs(build: SkiDataBuild): AsyncIterable<UpstreamRun> {
        for await (const feature of this.features('runs', build, runFeatureSchema)) {
            yield toRun(feature);
        }
    }

    private async *features<T>(file: FileName, build: SkiDataBuild, schema: z.ZodType<T>): AsyncIterable<T> {
        const blob = await this.cachedFile(file, build);
        const lines = createInterface({
            input: Readable.fromWeb(blob.stream() as Parameters<typeof Readable.fromWeb>[0]).pipe(createGunzip()),
            crlfDelay: Infinity,
        });
        let total = 0;
        let invalid = 0;
        for await (const line of lines) {
            const json = featureJson(line);
            if (json === undefined) continue;
            total++;
            const parsed = schema.safeParse(JSON.parse(json));
            if (parsed.success) {
                yield parsed.data;
            } else {
                invalid++;
            }
        }
        if (total === 0 || invalid > total * (this.options.maxInvalidShare ?? 0.01)) {
            throw new Error(`OpenSkiData ${file}.geojson: ${invalid} of ${total} features are invalid – format changed?`);
        }
    }

    private async cachedFile(file: FileName, build: SkiDataBuild): Promise<Blob> {
        const dataKey = `${CACHE_PREFIX}/${file}.geojson.gz`;
        const versionKey = `${CACHE_PREFIX}/${file}.version`;
        const cachedVersion = await (await this.cache.get(versionKey))?.text();
        if (cachedVersion !== build.version || !(await this.cache.get(dataKey))) {
            await this.download(file, build, dataKey, versionKey);
        }
        const blob = await this.cache.get(dataKey);
        if (!blob) throw new Error(`OpenSkiData ${file}.geojson missing in cache after download.`);
        return blob;
    }

    private download(file: FileName, build: SkiDataBuild, dataKey: string, versionKey: string): Promise<void> {
        const inFlightKey = `${file}@${build.version}`;
        let pending = this.downloads.get(inFlightKey);
        if (!pending) {
            pending = (async (): Promise<void> => {
                const url = `${this.baseUrl}/geojson/${file}.geojson`;
                const response = await fetchWithRetry(this.fetchFn, url, {
                    ...this.retry,
                    timeoutMs: this.options.downloadTimeoutMs ?? 60_000,
                    streaming: true,
                });
                if (!response.ok || !response.body) throw new Error(`OpenSkiData ${file}.geojson: HTTP ${response.status}`);
                const gzip = createGzip({ level: 1 });
                const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
                await Promise.all([pipeline(body, gzip), this.cache.put(dataKey, gzip)]);
                await this.cache.put(versionKey, new TextEncoder().encode(build.version));
            })().finally(() => this.downloads.delete(inFlightKey));
            this.downloads.set(inFlightKey, pending);
        }
        return pending;
    }
}

/** The exports hold one feature per line, separated by `,` lines, inside a FeatureCollection wrapper. */
function featureJson(line: string): string | undefined {
    const trimmed = line.trim().replace(/^,+|,+$/g, '');
    if (
        !trimmed.startsWith('{') ||
        trimmed.startsWith('{"type": "FeatureCollection"') ||
        trimmed.startsWith('{"type":"FeatureCollection"')
    ) {
        return undefined;
    }
    return trimmed;
}

function toSkiArea({ properties: p, geometry }: SkiAreaFeature): UpstreamSkiArea {
    const hint = p.viewportHint;
    // Small areas come with a degenerate hint (size 0, no bearing); they fall back to their geometry.
    const hasHint = !!hint?.rotatedWidthMeters && hint.rotatedWidthMeters > 0 && !!hint.rotatedHeightMeters && hint.rotatedHeightMeters > 0;
    const geometryExtent = new ExtentBuilder();
    for (const point of geometryPoints(geometry)) geometryExtent.add(point);
    const extent = geometryExtent.extent();
    const website = p.websites?.map((url) => websiteOf({ website: url })).find((url) => url !== undefined);
    return {
        upstreamId: p.id,
        ...(p.name && { name: p.name }),
        ...(p.status && { status: p.status }),
        activities: p.activities ?? [],
        ...(p.runConvention && { runConvention: p.runConvention }),
        places: (p.places ?? []).flatMap((place): UpstreamPlace[] => {
            const { country, region, locality } = place.localized.en;
            if (!place.iso3166_1Alpha2 || !country) return [];
            return [{ countryCode: place.iso3166_1Alpha2, countryName: country, ...(region && { region }), ...(locality && { locality }) }];
        }),
        sources: (p.sources ?? []).map((s) => ({ type: s.type, id: String(s.id) })),
        ...(hasHint && {
            viewportHint: {
                center: { lon: hint.center[0]!, lat: hint.center[1]! },
                bearingDeg: hint.bearing ?? 0,
                widthM: hint.rotatedWidthMeters!,
                heightM: hint.rotatedHeightMeters!,
            },
        }),
        ...(extent && { geometryExtent: extent }),
        ...toStatistics(p.statistics),
        ...(website && { website }),
    };
}

/** Downhill run lengths by difficulty and the elevation range; nothing when OpenSkiData has none of them. */
function toStatistics(statistics: SkiAreaFeature['properties']['statistics']): { statistics?: SkiAreaStatistics } {
    if (!statistics) return {};
    const byDifficulty = statistics.runs?.byActivity?.['downhill']?.byDifficulty ?? {};
    const runLengthKm = Object.fromEntries(
        Object.entries(byDifficulty).flatMap(([difficulty, figures]) =>
            figures.lengthInKm !== null && figures.lengthInKm !== undefined && figures.lengthInKm > 0
                ? [[difficulty, figures.lengthInKm]]
                : []
        )
    );
    const { minElevation, maxElevation } = statistics;
    const hasElevation = typeof minElevation === 'number' && typeof maxElevation === 'number';
    if (Object.keys(runLengthKm).length === 0 && !hasElevation) return {};
    return {
        statistics: { runLengthKm, ...(hasElevation && { minElevationM: minElevation, maxElevationM: maxElevation }) },
    };
}

function toLift(feature: LiftFeature): UpstreamLift {
    const { liftType, tunnel, capacity, occupancy, duration, heating, bubble, detachable } = feature.properties;
    const details = definedOnly({ capacity, occupancy, durationS: duration, heating, bubble, detachable });
    return {
        ...toSkiFeature(feature),
        ...(liftType && { liftType }),
        ...(tunnel === true && { tunnel }),
        ...(details && { details }),
    };
}

function toRun(feature: RunFeature): UpstreamRun {
    const { uses, difficulty, tunnel, grooming, lit } = feature.properties;
    const details = definedOnly({ grooming, lit });
    return {
        ...toSkiFeature(feature),
        uses: uses ?? [],
        ...(difficulty && { difficulty }),
        ...(tunnel === true && { tunnel }),
        ...(details && { details }),
    };
}

/** The entries that are neither null nor undefined (nor empty strings); undefined if none is left. */
function definedOnly<T extends object>(values: { [K in keyof T]: T[K] | null | undefined }): Partial<T> | undefined {
    const entries = Object.entries(values).filter(([, value]) => value !== null && value !== undefined && value !== '');
    return entries.length > 0 ? (Object.fromEntries(entries) as Partial<T>) : undefined;
}

function toSkiFeature({ properties: p, geometry }: LiftFeature | RunFeature): UpstreamSkiFeature {
    const isArea = geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon';
    return {
        ...(p.status && { status: p.status }),
        skiAreaIds: (p.skiAreas ?? []).map((a) => a.properties.id),
        ...(p.name && { name: p.name }),
        ...(p.ref && { ref: p.ref }),
        lines: geometry ? geometryLines(geometry.coordinates) : [],
        isArea,
    };
}

/** Lines (≥ 2 points) of any (multi) line or polygon geometry; point geometries yield none. */
function geometryLines(coordinates: unknown): TrackPoint[][] {
    if (!Array.isArray(coordinates) || typeof coordinates[0] === 'number') return [];
    if (Array.isArray(coordinates[0]) && typeof coordinates[0][0] === 'number') {
        const line = [...positions(coordinates)];
        return line.length > 1 ? [line] : [];
    }
    return coordinates.flatMap(geometryLines);
}

function* geometryPoints(geometry: z.infer<typeof geometrySchema>): Iterable<GeoPoint> {
    if (geometry) yield* positions(geometry.coordinates);
}

function* positions(value: unknown): Iterable<TrackPoint> {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number') {
        const [lon, lat, elevationM] = value as number[];
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
        yield { lon: lon!, lat: lat!, ...(Number.isFinite(elevationM) && { elevationM: elevationM! }) };
        return;
    }
    for (const child of value) yield* positions(child);
}
