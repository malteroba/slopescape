import { GeoTIFF } from 'geotiff';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { ElevationSource } from '@/application/ports/elevation-source';
import type { Logger } from '@/application/ports/logger';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { ElevationGrid } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { fillNoData, mosaic } from '@/domain/grid-operations';
import type { GridSpec } from '@/domain/grid-spec';
import { loggingFetch } from '../http/logging-fetch';
import { fetchWithRetry } from '../http/retrying-fetch';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const pad = (value: number, length: number): string => Math.abs(value).toString().padStart(length, '0');
/** Without data for this long, a download is given up; a tile has up to 50 MB. */
const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;
const MIN_VALID_ELEVATION = -1000;
/** At least half a pixel in degrees: GLO-30 pixels are up to 10″ wide (near the poles; 1″ up to 50° latitude). */
const MAX_HALF_PIXEL_DEG = 5 / 3600;

export function copernicusTileName(tile: DemTileId): string {
    const ns = tile.latFloor >= 0 ? 'N' : 'S';
    const ew = tile.lonFloor >= 0 ? 'E' : 'W';
    return `Copernicus_DSM_COG_10_${ns}${pad(tile.latFloor, 2)}_00_${ew}${pad(tile.lonFloor, 3)}_00_DEM`;
}

export function copernicusTileUrl(baseUrl: string, tile: DemTileId): string {
    const name = copernicusTileName(tile);
    return `${baseUrl.replace(/\/$/, '')}/${name}/${name}.tif`;
}

/**
 * Copernicus GLO-30, the global fallback (ADR-0003, ADR-0022). Each 1° tile is downloaded once in full into the
 * `BlobCache` and then read from there (offline-capable). Tiles that do not exist upstream (open sea) are
 * remembered as an empty cache entry and yield 0 m, so this source always covers a region.
 */
export class CopernicusElevationSource implements ElevationSource {
    readonly id = 'copernicus-glo30';
    readonly attribution =
        '© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA';
    readonly verticalDatum = 'EGM2008';
    readonly nativeResolution = { arcSec: 1 };

    private readonly tiffs = new Map<string, Promise<GeoTIFF | undefined>>();
    private readonly fetchFn: FetchFn;

    constructor(
        private readonly baseUrl: string,
        private readonly cache: BlobCache,
        private readonly log: Logger,
        fetchFn: FetchFn = (input, init) => fetch(input, init),
        /** Wait before a retry; tests skip it. */
        private readonly sleep?: (ms: number) => Promise<void>
    ) {
        this.fetchFn = loggingFetch(fetchFn, log, this.id);
    }

    /** Mosaic of the windows of all 1° tiles touching `bbox`; samples without data are 0 m. */
    async readRegion(bbox: BoundingBox, target: GridSpec): Promise<ElevationGrid> {
        // tiles reach half a pixel west and north of their degree square, so the east and south neighbours count too
        const reach = BoundingBox.create(
            bbox.minLon,
            Math.max(bbox.minLat - MAX_HALF_PIXEL_DEG, -90),
            Math.min(bbox.maxLon + MAX_HALF_PIXEL_DEG, 180),
            bbox.maxLat
        );
        const windows = await Promise.all(DemTileId.coveringBox(reach).map((tile) => this.readTileWindow(tile, bbox)));
        return mosaic(
            windows.filter((w): w is ElevationGrid => w !== undefined),
            target,
            'zero'
        );
    }

    /**
     * Native-resolution samples of `tile` covering its part of `bbox`; the grid's bbox is aligned to the source
     * pixels and may be slightly larger. `undefined` if the tile has no data (open sea) or no pixels in `bbox`.
     */
    async readTileWindow(tile: DemTileId, bbox: BoundingBox): Promise<ElevationGrid | undefined> {
        try {
            const tiff = await this.openTile(tile);
            if (!tiff) {
                return undefined;
            }
            const image = await tiff.getImage();
            const [tieLon, tieLat] = image.getOrigin() as [number, number];
            const [resLon, resLat] = image.getResolution() as [number, number];
            // GLO-30 is `RasterPixelIsPoint`: the tie point is the centre of the first pixel, not its outer corner
            const toCorner = image.pixelIsArea() ? 0 : 0.5;
            const originLon = tieLon - toCorner * resLon;
            const originLat = tieLat - toCorner * resLat;
            const clampX = (v: number): number => Math.min(Math.max(v, 0), image.getWidth());
            const clampY = (v: number): number => Math.min(Math.max(v, 0), image.getHeight());
            if (
                bbox.maxLon <= originLon ||
                bbox.minLon >= originLon + image.getWidth() * resLon ||
                bbox.minLat >= originLat ||
                bbox.maxLat <= originLat + image.getHeight() * resLat
            ) {
                return undefined;
            }
            // One pixel of padding (inside the tile) so bilinear sampling near the window edge has neighbours.
            const x0 = clampX(Math.floor((bbox.minLon - originLon) / resLon) - 1);
            const x1 = clampX(Math.ceil((bbox.maxLon - originLon) / resLon) + 1);
            const y0 = clampY(Math.floor((bbox.maxLat - originLat) / resLat) - 1);
            const y1 = clampY(Math.ceil((bbox.minLat - originLat) / resLat) + 1);
            const raster = await image.readRasters({ window: [x0, y0, x1, y1], interleave: true });
            const raw = Float32Array.from(raster as ArrayLike<number>, (v) => (v > MIN_VALID_ELEVATION ? v : Number.NaN));
            const spec = {
                bbox: BoundingBox.create(
                    originLon + x0 * resLon,
                    originLat + y1 * resLat,
                    originLon + x1 * resLon,
                    originLat + y0 * resLat
                ),
                width: x1 - x0,
                height: y1 - y0,
            };
            return new ElevationGrid(spec, fillNoData(raw, spec.width, spec.height, Number.NaN, 'zero'), 'zero');
        } catch (error) {
            throw new ElevationDataUnavailableError(`Could not read DEM tile ${copernicusTileName(tile)}: ${(error as Error).message}`);
        }
    }

    private openTile(tile: DemTileId): Promise<GeoTIFF | undefined> {
        const key = `${this.id}/${copernicusTileName(tile)}.tif`;
        let pending = this.tiffs.get(key);
        if (!pending) {
            pending = this.loadTile(tile, key);
            pending.catch(() => this.tiffs.delete(key));
            this.tiffs.set(key, pending);
        }
        return pending;
    }

    private async loadTile(tile: DemTileId, key: string): Promise<GeoTIFF | undefined> {
        let blob = await this.cache.get(key);
        if (!blob) {
            await this.download(tile, key);
            blob = await this.cache.get(key);
        }
        return blob && blob.size > 0 ? GeoTIFF.fromSource(blobSource(blob)) : undefined;
    }

    private async download(tile: DemTileId, key: string): Promise<void> {
        const response = await fetchWithRetry(this.fetchFn, copernicusTileUrl(this.baseUrl, tile), {
            attempts: ATTEMPTS,
            timeoutMs: TIMEOUT_MS,
            streaming: true,
            log: this.log,
            source: this.id,
            ...(this.sleep && { sleep: this.sleep }),
        });
        if (response.status === 404 || response.status === 403) {
            await this.cache.put(key, new Uint8Array(0));
            return;
        }
        if (!response.ok || !response.body) {
            throw new Error(`HTTP ${response.status}`);
        }
        await this.cache.put(key, response.body as AsyncIterable<Uint8Array>);
    }
}

type GeoTiffSource = Parameters<typeof GeoTIFF.fromSource>[0];

/** Reads byte ranges lazily from a (file-backed) Blob; geotiff's own `fromBlob` needs the browser-only FileReader. */
function blobSource(blob: Blob): GeoTiffSource {
    const source = {
        fileSize: blob.size,
        fetch: (slices: readonly { offset: number; length: number }[]): Promise<ArrayBuffer[]> =>
            Promise.all(slices.map((slice) => blob.slice(slice.offset, slice.offset + slice.length).arrayBuffer())),
        close: async (): Promise<void> => undefined,
    };
    return source as unknown as GeoTiffSource;
}
