import type { GeoTIFF } from 'geotiff';
import type { ElevationSource } from '@/application/ports/elevation-source';
import type { Logger } from '@/application/ports/logger';
import { BoundingBox } from '@/domain/bounding-box';
import type { ElevationGrid } from '@/domain/elevation-grid';
import type { GridSpec } from '@/domain/grid-spec';
import { type ProjectedExtent, type ProjectedRaster, projectedExtent, resampleProjected } from '@/domain/projected-raster';
import { LAEA_EUROPE } from '@/domain/projections/laea-europe';
import type { CogRangeSource } from '../cog/cog-range-source';

export interface BevAlsDtmOptions {
    /** Folder of one yearly mosaic, e.g. `https://data.bev.gv.at/download/ALS/DTM/20250915/`. */
    baseUrl: string;
    cog: CogRangeSource;
    log: Logger;
}

/** Edge length of a tile in EPSG:3035 metres; tiles are named by their south-west corner. */
const TILE_SIZE_M = 50_000;
/** Austria with a margin: regions outside are rejected without a request. */
const AUSTRIA = BoundingBox.create(9.4, 46.3, 17.3, 49.1);

export function bevTileName(east: number, north: number): string {
    return `ALS_DTM_CRS3035RES50000mN${north}E${east}`;
}

/**
 * Index of the coarsest level (levels ordered fine to coarse, as pixel sizes in metres) still at least as fine as
 * `spacingM`, so the target grid is sampled from the overview closest to its own spacing; level 0 if none is.
 */
export function chooseLevel(pixelSizesM: readonly number[], spacingM: number): number {
    let level = 0;
    pixelSizesM.forEach((size, i) => {
        if (size <= spacingM) level = i;
    });
    return level;
}

/**
 * BEV ALS-DTM, Austria, 1 m (05-data-sources §1a, ADR-0022): 50 km COG tiles in EPSG:3035 read with range requests
 * at the overview matching the target grid, reprojected in the domain. A region is only served if every sample
 * has data; otherwise, and on errors, `undefined` lets the next source (GLO-30) answer.
 */
export class BevAlsDtmElevationSource implements ElevationSource {
    readonly id = 'bev-als-dtm';
    readonly attribution = 'ALS-DTM © BEV – Bundesamt für Eich- und Vermessungswesen, CC BY 4.0';
    readonly verticalDatum = 'EVRF2000-AT';
    readonly nativeResolution = { metres: 1 };

    private readonly baseUrl: string;
    private readonly version: string;

    constructor(private readonly options: BevAlsDtmOptions) {
        this.baseUrl = options.baseUrl.replace(/\/?$/, '/');
        // the mosaic's reference date, the last path segment: part of the cache key
        this.version = new URL(this.baseUrl).pathname.split('/').filter(Boolean).pop() ?? 'unknown';
    }

    async readRegion(bbox: BoundingBox, target: GridSpec): Promise<ElevationGrid | undefined> {
        if (!AUSTRIA.containsBox(bbox)) return undefined;
        try {
            const extent = projectedExtent(bbox, LAEA_EUROPE);
            const spacingM = Math.min((extent.maxX - extent.minX) / target.width, (extent.maxY - extent.minY) / target.height);
            const rasters: ProjectedRaster[] = [];
            for (const [east, north] of tilesCovering(extent)) {
                const name = bevTileName(east, north);
                const tiff = await this.options.cog.open(`${this.baseUrl}${name}.tif`, `${this.id}/${this.version}/${name}`);
                if (!tiff) return undefined;
                const raster = await readWindow(tiff, extent, spacingM);
                if (raster) rasters.push(raster);
            }
            return resampleProjected(rasters, LAEA_EUROPE, target);
        } catch (error) {
            this.options.log.warn(`${this.id}: falling back, region not readable`, {
                error: error instanceof Error ? error.message : String(error),
            });
            return undefined;
        }
    }
}

function tilesCovering(extent: ProjectedExtent): [number, number][] {
    const tiles: [number, number][] = [];
    for (let north = Math.floor(extent.minY / TILE_SIZE_M); north <= Math.floor(extent.maxY / TILE_SIZE_M); north++) {
        for (let east = Math.floor(extent.minX / TILE_SIZE_M); east <= Math.floor(extent.maxX / TILE_SIZE_M); east++) {
            tiles.push([east * TILE_SIZE_M, north * TILE_SIZE_M]);
        }
    }
    return tiles;
}

/** The pixels of `extent` plus one pixel of margin from the overview matching `spacingM`; `undefined` if outside. */
async function readWindow(tiff: GeoTIFF, extent: ProjectedExtent, spacingM: number): Promise<ProjectedRaster | undefined> {
    const full = await tiff.getImage(0);
    const [originX, originY] = full.getOrigin() as [number, number];
    const [minX, , maxX] = full.getBoundingBox() as [number, number, number, number];
    const levels = await Promise.all(Array.from({ length: await tiff.getImageCount() }, (_, i) => tiff.getImage(i)));
    // overviews carry no geo tags: their pixels span the same extent
    const pixelSizes = levels.map((image) => (maxX - minX) / image.getWidth());
    const level = chooseLevel(pixelSizes, spacingM);
    const image = levels[level]!;
    const size = pixelSizes[level]!;
    const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), max);
    const c0 = clamp(Math.floor((extent.minX - originX) / size) - 1, image.getWidth());
    const c1 = clamp(Math.ceil((extent.maxX - originX) / size) + 1, image.getWidth());
    const r0 = clamp(Math.floor((originY - extent.maxY) / size) - 1, image.getHeight());
    const r1 = clamp(Math.ceil((originY - extent.minY) / size) + 1, image.getHeight());
    if (c1 <= c0 || r1 <= r0) return undefined;
    const raster = await image.readRasters({ window: [c0, r0, c1, r1], interleave: true });
    return {
        originX: originX + c0 * size,
        originY: originY - r0 * size,
        pixelSizeM: size,
        width: c1 - c0,
        height: r1 - r0,
        values: Float32Array.from(raster as ArrayLike<number>),
        noData: full.getGDALNoData() ?? Number.NaN,
    };
}
