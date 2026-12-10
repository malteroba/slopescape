import { fromUrl } from 'geotiff';
import type { ElevationTileSource } from '@/application/ports/elevation-tile-source';
import type { DemTileId } from '@/domain/dem-tile-id';
import { ElevationGrid } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import type { GridSpec } from '@/domain/grid-spec';

const pad = (value: number, length: number): string => Math.abs(value).toString().padStart(length, '0');

export function copernicusTileName(tile: DemTileId): string {
    const ns = tile.latFloor >= 0 ? 'N' : 'S';
    const ew = tile.lonFloor >= 0 ? 'E' : 'W';
    return `Copernicus_DSM_COG_10_${ns}${pad(tile.latFloor, 2)}_00_${ew}${pad(tile.lonFloor, 3)}_00_DEM`;
}

export function copernicusTileUrl(baseUrl: string, tile: DemTileId): string {
    const name = copernicusTileName(tile);
    return `${baseUrl.replace(/\/$/, '')}/${name}/${name}.tif`;
}

/** Reads Copernicus GLO-30 Cloud Optimized GeoTIFFs via HTTP range requests. */
export class CopernicusCogTileSource implements ElevationTileSource {
    readonly sourceId = 'copernicus-glo30';
    readonly attribution =
        '© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA';
    readonly nativeResolutionArcSec = 1;

    constructor(private readonly baseUrl: string) {}

    async readWindow(tile: DemTileId, target: GridSpec): Promise<ElevationGrid> {
        const url = copernicusTileUrl(this.baseUrl, tile);
        try {
            const tiff = await fromUrl(url);
            const image = await tiff.getImage();
            const [originLon, originLat] = image.getOrigin() as [number, number];
            const [resLon, resLat] = image.getResolution() as [number, number];
            const clampX = (v: number): number => Math.min(Math.max(v, 0), image.getWidth());
            const clampY = (v: number): number => Math.min(Math.max(v, 0), image.getHeight());
            const window = [
                clampX(Math.floor((target.bbox.minLon - originLon) / resLon)),
                clampY(Math.floor((target.bbox.maxLat - originLat) / resLat)),
                clampX(Math.ceil((target.bbox.maxLon - originLon) / resLon)),
                clampY(Math.ceil((target.bbox.minLat - originLat) / resLat)),
            ];
            const raster = await image.readRasters({
                window,
                width: target.width,
                height: target.height,
                resampleMethod: 'bilinear',
                interleave: true,
            });
            const values = Float32Array.from(raster as ArrayLike<number>, (v) => (Number.isFinite(v) && v > -1000 ? v : 0));
            return new ElevationGrid(target, values, 'zero');
        } catch (error) {
            throw new ElevationDataUnavailableError(`Could not read DEM tile ${copernicusTileName(tile)}: ${(error as Error).message}`);
        }
    }
}
