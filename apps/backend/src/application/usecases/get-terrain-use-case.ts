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
}

export interface GetTerrainOptions {
    /** Keeps finished grids, so a repeated request skips reading, reprojecting and resampling the source. */
    cache?: BlobCache;
    /** Lifetime of cached grids (source tiles and blocks are cached by the sources themselves). */
    cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NO_DATA_FILLS: readonly NoDataFill[] = ['zero', 'nearest'];
/** Cached grid: one byte `NoDataFill` index, three bytes padding, then the Float32 samples (platform order, LE). */
const HEADER_BYTES = 4;
/** Part of the cache key; raised when sources yield other heights than before, so older grids are not served. */
const GRID_VERSION = 2;

/**
 * Elevation grid of a region from the first source (priority order, finest first) that covers it completely
 * (FR-TERRAIN-008/009, ADR-0022); the whole grid comes from that one source. Finished grids are cached per source,
 * region and grid size.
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
        // a finer source is only cached if it covered the region, so the first cached grid is the one to serve
        for (const { source, target } of candidates) {
            const grid = await this.fromCache(source, target);
            if (grid) return this.result(source, grid);
        }
        for (const { source, target } of candidates) {
            const grid = await source.readRegion(bbox, target);
            if (grid) {
                await this.options.cache?.put(cacheKey(source, target), encodeGrid(grid));
                return this.result(source, grid);
            }
        }
        throw new ElevationDataUnavailableError('No elevation source covers the region.');
    }

    private async fromCache(source: ElevationSource, target: GridSpec): Promise<ElevationGrid | undefined> {
        const blob = await this.options.cache?.get(cacheKey(source, target), {
            maxAgeMs: this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
        });
        return blob && decodeGrid(new Uint8Array(await blob.arrayBuffer()), target);
    }

    private result(source: ElevationSource, grid: ElevationGrid): TerrainResult {
        return { grid, source: source.id, verticalDatum: source.verticalDatum, attribution: source.attribution };
    }
}

function cacheKey(source: ElevationSource, target: GridSpec): string {
    const { bbox, width, height } = target;
    const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');
    return `terrain/v${GRID_VERSION}/${source.id}/${box}_${width}x${height}.f32`;
}

function encodeGrid(grid: ElevationGrid): Uint8Array {
    const bytes = new Uint8Array(HEADER_BYTES + grid.values.byteLength);
    bytes[0] = NO_DATA_FILLS.indexOf(grid.noDataFill);
    bytes.set(new Uint8Array(grid.values.buffer, grid.values.byteOffset, grid.values.byteLength), HEADER_BYTES);
    return bytes;
}

/** The cached grid, or `undefined` if the entry does not fit the target (treated as missing). */
function decodeGrid(bytes: Uint8Array, target: GridSpec): ElevationGrid | undefined {
    const noDataFill = NO_DATA_FILLS[bytes[0] ?? -1];
    if (!noDataFill || bytes.byteLength !== HEADER_BYTES + target.width * target.height * 4) return undefined;
    // copied into an aligned buffer of its own
    const values = new Float32Array(bytes.slice(HEADER_BYTES).buffer);
    return new ElevationGrid(target, values, noDataFill);
}
