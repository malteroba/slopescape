import type { ElevationTileSource } from '@/application/ports/elevation-tile-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { DemTileId } from '@/domain/dem-tile-id';
import { ElevationGrid } from '@/domain/elevation-grid';
import { samplePosition } from '@/domain/grid-spec';

/** Planar test terrain: 1000 m at lon 9°, rising 100 m per 0.1° towards the east. */
export const fakeElevationAt = (lon: number): number => 1000 + (lon - 9) * 1000;

/** Returns a pixel-aligned window (10″ pixels) of {@link fakeElevationAt}; tiles in `missingTiles` have no data. */
export class FakeElevationTileSource implements ElevationTileSource {
    static readonly PIXEL_DEG = 10 / 3600;

    readonly sourceId = 'fake';
    readonly attribution = 'fake data';
    readonly nativeResolutionArcSec = 1;
    readonly requests: { tile: DemTileId; bbox: BoundingBox }[] = [];
    readonly missingTiles: DemTileId[] = [];

    async readTileWindow(tile: DemTileId, bbox: BoundingBox): Promise<ElevationGrid | undefined> {
        this.requests.push({ tile, bbox });
        if (this.missingTiles.some((t) => t.equals(tile))) {
            return undefined;
        }
        const px = FakeElevationTileSource.PIXEL_DEG;
        const snapDown = (v: number, base: number): number => base + Math.floor((v - base) / px + 1e-9) * px;
        const snapUp = (v: number, base: number): number => base + Math.ceil((v - base) / px - 1e-9) * px;
        const aligned = BoundingBox.create(
            snapDown(bbox.minLon, tile.lonFloor),
            snapDown(bbox.minLat, tile.latFloor),
            snapUp(bbox.maxLon, tile.lonFloor),
            snapUp(bbox.maxLat, tile.latFloor)
        );
        const spec = { bbox: aligned, width: Math.round(aligned.widthDeg / px), height: Math.round(aligned.heightDeg / px) };
        const values = new Float32Array(spec.width * spec.height);
        for (let row = 0; row < spec.height; row++) {
            for (let col = 0; col < spec.width; col++) {
                values[row * spec.width + col] = fakeElevationAt(samplePosition(spec, col, row).lon);
            }
        }
        return new ElevationGrid(spec, values, 'zero');
    }
}
