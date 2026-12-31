import sharp from 'sharp';
import type { BaseMapSource, EncodedTile } from '@/application/ports/base-map-source';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { Logger } from '@/application/ports/logger';
import type { MapTileSource } from '@/application/ports/map-tile-source';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import type { BoundingBox } from '@/domain/bounding-box';
import { TextureUnavailableError } from '@/domain/errors';
import { type MapTileId, mapTileKey } from '@/domain/map-tile-id';
import { RasterImage } from '@/domain/raster-image';
import { loggingFetch } from '../http/logging-fetch';
import { fetchWithRetry } from '../http/retrying-fetch';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface XyzProviderConfig {
    sourceId: string;
    /**
     * URL with `{z}`, `{x}` and `{y}` (XYZ) or `{-y}` (TMS, rows counted from the south) placeholders, or with `{bbox}`
     * for a WMS GetMap request: the tile's extent in EPSG:3857 metres (`minX,minY,maxX,maxY`, the axis order of
     * EPSG:3857 in WMS 1.3.0); such a template asks for `CRS=EPSG:3857&WIDTH=256&HEIGHT=256` itself.
     */
    urlTemplate: string;
    attribution: string;
    /** The terms ask for the attribution on the map itself; default: the About dialog is enough. */
    attributionOnMap?: boolean;
    coverage: BoundingBox;
    maxZoom: number;
    /** Type of the images, for those shown as they are; default `image/jpeg`. */
    contentType?: string;
    /** Requests to this provider at the same time, over all users; default 2. */
    maxConcurrentRequests?: number;
    /** How long downloaded tiles stay cached; omitted = forever. */
    cacheTtlMs?: number;
    /**
     * Areas of these colours at the tile edge mean "no imagery here" (some servers answer 200 with white or black
     * outside their coverage): they become transparent, so another source fills them, and tiles consisting only of them
     * count as missing.
     */
    emptyTileColors?: readonly (readonly [number, number, number])[];
}

export interface XyzMapTileSourceOptions {
    userAgent: string;
    fetchFn?: FetchFn;
    /** Tile requests. */
    log: Logger;
    /** Wait before a retry; tests skip it. */
    sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_CONCURRENT_REQUESTS = 2;
/** Short, as visitors wait and a tile holds one of the few slots of its provider. */
const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
const DEFAULT_CONTENT_TYPE = 'image/jpeg';
/** JPEG noise of the empty colour. */
const EMPTY_TILE_TOLERANCE = 2;
/** The imagery's last pixels before the empty colour are blurred into it by the JPEG compression (measured: 1–2 px). */
const EMPTY_EDGE_PIXELS = 2;
/** Smallest empty area (1 % of a tile): smaller white areas, e.g. overexposed snow, stay part of the photo. */
const EMPTY_MIN_AREA = 655;

const MERCATOR_HALF_WORLD_M = 20037508.342789244;

/** The tile numbers are integers; they are encoded in the form static analysis (CodeQL) recognises as safe in a URL. */
export function tileUrl(template: string, tile: MapTileId): string {
    const tiles = 2 ** tile.z;
    const size = (2 * MERCATOR_HALF_WORLD_M) / tiles;
    const minX = -MERCATOR_HALF_WORLD_M + tile.x * size;
    const maxY = MERCATOR_HALF_WORLD_M - tile.y * size;
    const bbox = [minX, maxY - size, minX + size, maxY].map((v) => v.toFixed(2)).join(',');
    return template
        .replace('{z}', encodeURIComponent(tile.z))
        .replace('{x}', encodeURIComponent(tile.x))
        .replace('{-y}', encodeURIComponent(tiles - 1 - tile.y))
        .replace('{y}', encodeURIComponent(tile.y))
        .replace('{bbox}', bbox);
}

/**
 * Generic XYZ/WMTS raster tile provider. Tiles are cached in the `BlobCache`; tiles that do not exist
 * upstream (404) are remembered as empty entries. Requests per provider are limited (tile usage policies).
 */
export class XyzMapTileSource implements MapTileSource, BaseMapSource {
    private readonly limiter: ConcurrencyLimiter;
    private readonly fetchFn: FetchFn;

    constructor(
        private readonly config: XyzProviderConfig,
        private readonly cache: BlobCache,
        private readonly options: XyzMapTileSourceOptions
    ) {
        this.limiter = new ConcurrencyLimiter(config.maxConcurrentRequests ?? DEFAULT_CONCURRENT_REQUESTS);
        this.fetchFn = loggingFetch(
            options.fetchFn ?? ((input, init): Promise<Response> => fetch(input, init)),
            options.log,
            config.sourceId
        );
    }

    get sourceId(): string {
        return this.config.sourceId;
    }

    get attribution(): string {
        return this.config.attribution;
    }

    get attributionOnMap(): boolean {
        return this.config.attributionOnMap ?? false;
    }

    get coverage(): BoundingBox {
        return this.config.coverage;
    }

    get maxZoom(): number {
        return this.config.maxZoom;
    }

    get urlTemplate(): string {
        return this.config.urlTemplate;
    }

    async prefetchTile(tile: MapTileId, signal?: AbortSignal): Promise<void> {
        try {
            await this.loadBytes(tile, signal);
        } catch (error) {
            throw this.unavailable(tile, error);
        }
    }

    async readTile(tile: MapTileId): Promise<RasterImage | undefined> {
        try {
            const bytes = await this.loadBytes(tile);
            if (bytes.byteLength === 0) {
                return undefined;
            }
            const image = await decode(bytes);
            for (const empty of this.config.emptyTileColors ?? []) {
                const visible = image.clearColor(empty, {
                    tolerance: EMPTY_TILE_TOLERANCE,
                    grow: EMPTY_EDGE_PIXELS,
                    minArea: EMPTY_MIN_AREA,
                });
                if (!visible) {
                    return undefined;
                }
            }
            return image;
        } catch (error) {
            throw this.unavailable(tile, error);
        }
    }

    async readEncodedTile(tile: MapTileId): Promise<EncodedTile | undefined> {
        try {
            const bytes = await this.loadBytes(tile);
            if (bytes.byteLength === 0) {
                return undefined;
            }
            return { bytes, contentType: this.config.contentType ?? DEFAULT_CONTENT_TYPE };
        } catch (error) {
            throw this.unavailable(tile, error);
        }
    }

    private unavailable(tile: MapTileId, error: unknown): TextureUnavailableError {
        return new TextureUnavailableError(
            `Could not load tile ${mapTileKey(tile)} of ${this.config.sourceId}: ${(error as Error).message}`
        );
    }

    /** From the cache or the provider; empty if the provider has no such tile. */
    private async loadBytes(tile: MapTileId, signal?: AbortSignal): Promise<Uint8Array> {
        const key = `map-tiles/${this.config.sourceId}/${mapTileKey(tile)}`;
        const cached = await this.cachedBytes(key);
        if (cached) {
            return cached;
        }
        const bytes = await this.limiter.run(() => {
            signal?.throwIfAborted();
            return this.download(tile);
        });
        await this.cache.put(key, bytes);
        return bytes;
    }

    private async cachedBytes(key: string): Promise<Uint8Array | undefined> {
        const blob = await this.cache.get(key, { maxAgeMs: this.config.cacheTtlMs });
        return blob && new Uint8Array(await blob.arrayBuffer());
    }

    private async download(tile: MapTileId): Promise<Uint8Array> {
        const headers = { 'User-Agent': this.options.userAgent };
        const response = await fetchWithRetry(
            (url, init) => this.fetchFn(url, { ...init, headers }),
            tileUrl(this.config.urlTemplate, tile),
            {
                attempts: ATTEMPTS,
                timeoutMs: TIMEOUT_MS,
                log: this.options.log,
                source: this.sourceId,
                ...(this.options.sleep && { sleep: this.options.sleep }),
            }
        );
        if (response.status === 404 || response.status === 204) {
            return new Uint8Array(0);
        }
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return new Uint8Array(await response.arrayBuffer());
    }
}

async function decode(bytes: Uint8Array): Promise<RasterImage> {
    const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return new RasterImage(info.width, info.height, new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength));
}
