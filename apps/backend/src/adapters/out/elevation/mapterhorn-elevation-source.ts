import sharp from 'sharp';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { ElevationSource } from '@/application/ports/elevation-source';
import type { Logger } from '@/application/ports/logger';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import { BoundingBox } from '@/domain/bounding-box';
import type { ElevationGrid } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { type GridSpec, coarsenGridSpec, sampleSpacing } from '@/domain/grid-spec';
import { type MapTileId, mapTileKey } from '@/domain/map-tile-id';
import { type ProjectedRaster, resampleProjected } from '@/domain/projected-raster';
import { MERCATOR_WORLD_M, WEB_MERCATOR } from '@/domain/projections/web-mercator';
import { type TileRange, tilesIn } from '@/domain/web-mercator';
import { loggingFetch } from '../http/logging-fetch';
import { type FetchFn, fetchWithRetry } from '../http/retrying-fetch';

export interface MapterhornOptions {
    /** Tile server, `<baseUrl>/{z}/{x}/{y}.webp`. */
    baseUrl: string;
    userAgent: string;
    log: Logger;
    /** Lifetime of downloaded tiles; Mapterhorn replaces them under the same URL. Omitted = forever. */
    cacheTtlMs?: number;
    fetchFn?: FetchFn;
    /** Wait before a retry; tests skip it. */
    sleep?: (ms: number) => Promise<void>;
}

const TILE_PIXELS = 512;
/** Tiles exist worldwide up to this zoom (from GLO-30 where nothing finer is known), above it only for finer data. */
const WORLDWIDE_ZOOM = 12;
const MAX_ZOOM = 17;
const MAX_CONCURRENT_REQUESTS = 8;
/** Few and short attempts: the next source can answer instead. */
const ATTEMPTS = 2;
const TIMEOUT_MS = 8_000;
/** The use of the Japanese elevation data may need an approval under the Survey Act (05-data-sources §1a). */
const JAPAN = BoundingBox.create(122, 20, 154, 46);

/** Zoom with pixels at least as fine as `spacingM` at latitude `lat`, as coarse as possible. */
export function chooseElevationZoom(spacingM: number, lat: number): number {
    const zoom = Math.ceil(Math.log2(groundPixelSize(0, lat) / spacingM));
    return Math.min(MAX_ZOOM, Math.max(WORLDWIDE_ZOOM, zoom));
}

/** True ground distance in metres between two pixels at zoom `z`. */
const groundPixelSize = (z: number, lat: number): number => mercatorPixelSize(z) * Math.cos((lat * Math.PI) / 180);

/** Distance between two pixels at zoom `z` in Web Mercator metres. */
const mercatorPixelSize = (z: number): number => MERCATOR_WORLD_M / (TILE_PIXELS * 2 ** z);

/**
 * Mapterhorn, the best open elevation models of many countries merged into one tile set (05-data-sources §1a,
 * ADR-0046). Read at the zoom matching the target grid; where the data is coarser, the tiles of lower zooms fill in.
 */
export class MapterhornElevationSource implements ElevationSource {
    readonly id = 'mapterhorn';
    readonly attribution = '© Mapterhorn and its sources, https://mapterhorn.com/attribution';
    /** The heights of the merged models are not converted to a common reference. */
    readonly verticalDatum = 'national height systems';
    readonly nativeResolution = { metres: 1 };

    private readonly baseUrl: string;
    private readonly fetchFn: FetchFn;
    private readonly limiter = new ConcurrencyLimiter(MAX_CONCURRENT_REQUESTS);

    constructor(
        private readonly cache: BlobCache,
        private readonly options: MapterhornOptions
    ) {
        this.baseUrl = options.baseUrl.replace(/\/$/, '');
        const { fetchFn = (input, init): Promise<Response> => fetch(input, init), userAgent } = options;
        this.fetchFn = loggingFetch(
            (input, init) => fetchFn(input, { ...init, headers: { 'User-Agent': userAgent } }),
            options.log,
            this.id
        );
    }

    async readRegion(bbox: BoundingBox, target: GridSpec): Promise<ElevationGrid | undefined> {
        if (JAPAN.intersects(bbox)) return undefined;
        const { lat } = bbox.center();
        const rasters: ProjectedRaster[] = [];
        let finestPixelM: number | undefined;
        for (let z = chooseElevationZoom(sampleSpacing(target), lat); z >= WORLDWIDE_ZOOM; z--) {
            const { raster, tiles, missing } = await this.readZoom(bbox, z);
            if (tiles > 0) {
                rasters.push(raster);
                finestPixelM ??= groundPixelSize(z, lat);
            }
            if (missing === 0) break;
        }
        if (finestPixelM === undefined) return undefined;
        // no more samples than the data has pixels
        return resampleProjected(rasters, WEB_MERCATOR, coarsenGridSpec(target, finestPixelM));
    }

    /** All tiles of the region at one zoom in one raster; missing ones are NaN, so the next raster fills them. */
    private async readZoom(bbox: BoundingBox, z: number): Promise<{ raster: ProjectedRaster; tiles: number; missing: number }> {
        const range = tilesAround(bbox, z);
        const width = (range.maxX - range.minX + 1) * TILE_PIXELS;
        const height = (range.maxY - range.minY + 1) * TILE_PIXELS;
        const values = new Float32Array(width * height).fill(Number.NaN);
        const ids = tilesIn(range);
        const found = await Promise.all(
            ids.map(async (tile) => {
                const heights = await this.readTile(tile);
                if (!heights) return false;
                const offset = (tile.y - range.minY) * TILE_PIXELS * width + (tile.x - range.minX) * TILE_PIXELS;
                for (let row = 0; row < TILE_PIXELS; row++) {
                    values.set(heights.subarray(row * TILE_PIXELS, (row + 1) * TILE_PIXELS), offset + row * width);
                }
                return true;
            })
        );
        const tiles = found.filter(Boolean).length;
        const pixelSizeM = mercatorPixelSize(z);
        const raster = {
            originX: range.minX * TILE_PIXELS * pixelSizeM - MERCATOR_WORLD_M / 2,
            originY: MERCATOR_WORLD_M / 2 - range.minY * TILE_PIXELS * pixelSizeM,
            pixelSizeM,
            width,
            height,
            values,
            noData: Number.NaN,
        };
        return { raster, tiles, missing: ids.length - tiles };
    }

    private async readTile(tile: MapTileId): Promise<Float32Array | undefined> {
        try {
            const bytes = await this.loadBytes(tile);
            return bytes.byteLength === 0 ? undefined : await decodeTerrarium(bytes);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new ElevationDataUnavailableError(`Could not load elevation tile ${mapTileKey(tile)} of ${this.id}: ${reason}`);
        }
    }

    /** From the cache or the server; empty if there is no such tile. */
    private async loadBytes(tile: MapTileId): Promise<Uint8Array> {
        const key = `${this.id}/${mapTileKey(tile)}.webp`;
        const cached = await this.cache.get(key, { maxAgeMs: this.options.cacheTtlMs });
        if (cached) return new Uint8Array(await cached.arrayBuffer());
        const bytes = await this.limiter.run(() => this.download(tile));
        await this.cache.put(key, bytes);
        return bytes;
    }

    private async download(tile: MapTileId): Promise<Uint8Array> {
        const response = await fetchWithRetry(this.fetchFn, `${this.baseUrl}/${mapTileKey(tile)}.webp`, {
            attempts: ATTEMPTS,
            timeoutMs: TIMEOUT_MS,
            log: this.options.log,
            source: this.id,
            ...(this.options.sleep && { sleep: this.options.sleep }),
        });
        if (response.status === 404) return new Uint8Array(0);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
    }
}

/** Tiles of `bbox` and of one pixel around it, the neighbours of its outermost samples. */
function tilesAround(bbox: BoundingBox, z: number): TileRange {
    const pixelSizeM = mercatorPixelSize(z);
    const last = 2 ** z - 1;
    const tile = (offsetM: number, margin: number): number =>
        Math.min(last, Math.max(0, Math.floor((offsetM / pixelSizeM + margin) / TILE_PIXELS)));
    const northWest = WEB_MERCATOR.forward({ lon: bbox.minLon, lat: bbox.maxLat });
    const southEast = WEB_MERCATOR.forward({ lon: bbox.maxLon, lat: bbox.minLat });
    const half = MERCATOR_WORLD_M / 2;
    return {
        z,
        minX: tile(northWest.x + half, -1),
        minY: tile(half - northWest.y, -1),
        maxX: tile(southEast.x + half, 1),
        maxY: tile(half - southEast.y, 1),
    };
}

/** Heights of a tile in Terrarium encoding: `red · 256 + green + blue / 256 − 32768` metres. */
async function decodeTerrarium(bytes: Uint8Array): Promise<Float32Array> {
    const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== TILE_PIXELS || info.height !== TILE_PIXELS || info.channels !== 3) {
        throw new Error(`unexpected image ${info.width}×${info.height}, ${info.channels} channels`);
    }
    const heights = new Float32Array(TILE_PIXELS * TILE_PIXELS);
    for (let i = 0; i < heights.length; i++) {
        heights[i] = data[i * 3]! * 256 + data[i * 3 + 1]! + data[i * 3 + 2]! / 256 - 32768;
    }
    return heights;
}
