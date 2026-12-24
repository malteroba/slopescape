import type { BlobCache } from '@/application/ports/blob-cache';
import type { ElevationSource } from '@/application/ports/elevation-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { ElevationGrid, type NoDataFill } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { type GridSpec, computeTargetGridSpec } from '@/domain/grid-spec';
import type { RegionLimits } from '@/domain/region-limits';

export interface TerrainResult {
    grid: ElevationGrid;
    source: string;
    verticalDatum: string;
    attribution: string;
    /** A better source could not be read; a later request may yield finer heights. */
    provisional: boolean;
}

export interface GetTerrainOptions {
    /** Keeps finished grids, so a repeated request skips reading, reprojecting and resampling the source. */
    cache?: BlobCache;
    /** Lifetime of cached grids (source tiles are cached by the sources themselves). */
    cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Lifetime of provisional grids: the time until a source that failed is asked again for the region. */
export const PROVISIONAL_TTL_MS = 10 * 60 * 1000;
const NO_DATA_FILLS: readonly NoDataFill[] = ['zero', 'nearest'];
/**
 * Cached grid: one byte `NoDataFill` index, three bytes padding, width and height as Uint16, then the Float32 samples
 * (platform order, LE).
 */
const HEADER_BYTES = 8;
/** Part of the cache key; raised when sources yield other heights than before, so older grids are not served. */
const GRID_VERSION = 3;

/**
 * Elevation grid of a region from the first source (priority order, finest first) that covers it completely
 * (FR-TERRAIN-008/009, ADR-0022); the whole grid comes from that one source. Finished grids are cached per source,
 * region and grid size. If a source cannot be read, its expired grid or the next source answers for a short time
 * (ADR-0046).
 */
export class GetTerrainUseCase {
    constructor(
        private readonly sources: readonly ElevationSource[],
        private readonly limits: RegionLimits,
        private readonly options: GetTerrainOptions = {}
    ) {}

    async execute(bbox: BoundingBox, maxSize?: number): Promise<TerrainResult> {
        this.limits.assertWithinLimits(bbox);
        const candidates = this.sources.map((source) => ({
            source,
            target: computeTargetGridSpec(bbox, source.nativeResolution, this.limits, maxSize),
        }));
        const cacheTtlMs = this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
        // a finer source is only cached if it covered the region, so the first cached grid is the one to serve
        for (const { source, target } of candidates) {
            const grid = await this.fromCache(cacheKey(source, target), target, cacheTtlMs);
            if (grid) return result(source, grid);
        }
        for (const { source, target } of candidates) {
            const grid = await this.fromCache(provisionalKey(source, target), target, PROVISIONAL_TTL_MS);
            if (grid) return result(source, grid, true);
        }
        let failure: ElevationDataUnavailableError | undefined;
        for (const { source, target } of candidates) {
            let grid: ElevationGrid | undefined;
            try {
                grid = await source.readRegion(bbox, target);
            } catch (error) {
                if (!(error instanceof ElevationDataUnavailableError)) throw error;
                failure = error;
                // heights hardly change: an expired grid is better than one of a coarser source
                grid = await this.fromCache(cacheKey(source, target), target);
            }
            if (grid) {
                const provisional = failure !== undefined;
                await this.options.cache?.put((provisional ? provisionalKey : cacheKey)(source, target), encodeGrid(grid));
                return result(source, grid, provisional);
            }
        }
        throw failure ?? new ElevationDataUnavailableError('No elevation source covers the region.');
    }

    private async fromCache(key: string, target: GridSpec, maxAgeMs?: number): Promise<ElevationGrid | undefined> {
        const blob = await this.options.cache?.get(key, { maxAgeMs });
        return blob && decodeGrid(new Uint8Array(await blob.arrayBuffer()), target.bbox);
    }
}

function result(source: ElevationSource, grid: ElevationGrid, provisional = false): TerrainResult {
    return { grid, source: source.id, verticalDatum: source.verticalDatum, attribution: source.attribution, provisional };
}

const cacheKey = (source: ElevationSource, target: GridSpec): string => `terrain/v${GRID_VERSION}/${gridPath(source, target)}`;

const provisionalKey = (source: ElevationSource, target: GridSpec): string =>
    `terrain/v${GRID_VERSION}/provisional/${gridPath(source, target)}`;

function gridPath(source: ElevationSource, target: GridSpec): string {
    const { bbox, width, height } = target;
    const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');
    return `${source.id}/${box}_${width}x${height}.f32`;
}

function encodeGrid(grid: ElevationGrid): Uint8Array {
    const bytes = new Uint8Array(HEADER_BYTES + grid.values.byteLength);
    bytes[0] = NO_DATA_FILLS.indexOf(grid.noDataFill);
    new Uint16Array(bytes.buffer, 4, 2).set([grid.spec.width, grid.spec.height]);
    bytes.set(new Uint8Array(grid.values.buffer, grid.values.byteOffset, grid.values.byteLength), HEADER_BYTES);
    return bytes;
}

/** The cached grid, or `undefined` if the entry is damaged (treated as missing). */
function decodeGrid(bytes: Uint8Array, bbox: BoundingBox): ElevationGrid | undefined {
    const noDataFill = NO_DATA_FILLS[bytes[0] ?? -1];
    if (!noDataFill || bytes.byteLength < HEADER_BYTES) return undefined;
    // copied into aligned buffers of their own
    const [width = 0, height = 0] = new Uint16Array(bytes.slice(4, HEADER_BYTES).buffer);
    if (width === 0 || bytes.byteLength !== HEADER_BYTES + width * height * 4) return undefined;
    return new ElevationGrid({ bbox, width, height }, new Float32Array(bytes.slice(HEADER_BYTES).buffer), noDataFill);
}
