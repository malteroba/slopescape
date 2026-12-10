import type { ElevationTileSource } from '@/application/ports/elevation-tile-source';
import type { DemTileId } from '@/domain/dem-tile-id';
import { ElevationGrid } from '@/domain/elevation-grid';
import type { GridSpec } from '@/domain/grid-spec';

/** Returns a deterministic slope: elevation grows from west to east. */
export class FakeElevationTileSource implements ElevationTileSource {
    readonly sourceId = 'fake';
    readonly attribution = 'fake data';
    readonly nativeResolutionArcSec = 1;
    readonly requests: { tile: DemTileId; target: GridSpec }[] = [];

    async readWindow(tile: DemTileId, target: GridSpec): Promise<ElevationGrid> {
        this.requests.push({ tile, target });
        const values = new Float32Array(target.width * target.height);
        for (let row = 0; row < target.height; row++) {
            for (let col = 0; col < target.width; col++) {
                values[row * target.width + col] = 1000 + col;
            }
        }
        return new ElevationGrid(target, values, 'zero');
    }
}
