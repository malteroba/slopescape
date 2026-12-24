import type { ElevationSource } from '@/application/ports/elevation-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { ElevationGrid } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { type GridSpec, type NativeResolution, samplePosition } from '@/domain/grid-spec';

/** Planar test terrain: 1000 m at lon 9°, rising 100 m per 0.1° towards the east. */
export const fakeElevationAt = (lon: number): number => 1000 + (lon - 9) * 1000;

/** Samples {@link fakeElevationAt} plus `offsetM` at the target cell centres; covers nothing if `covers` is false. */
export class FakeElevationSource implements ElevationSource {
    readonly attribution: string;
    readonly verticalDatum = 'EGM2008';
    readonly requests: { bbox: BoundingBox; target: GridSpec }[] = [];
    covers = true;
    /** Fails like a source that cannot be reached. */
    reachable = true;

    constructor(
        readonly id = 'fake',
        readonly nativeResolution: NativeResolution = { arcSec: 1 },
        private readonly offsetM = 0
    ) {
        this.attribution = `${id} data`;
    }

    async readRegion(bbox: BoundingBox, target: GridSpec): Promise<ElevationGrid | undefined> {
        this.requests.push({ bbox, target });
        if (!this.reachable) throw new ElevationDataUnavailableError(`${this.id} unreachable`);
        if (!this.covers) return undefined;
        const values = new Float32Array(target.width * target.height);
        for (let row = 0; row < target.height; row++) {
            for (let col = 0; col < target.width; col++) {
                values[row * target.width + col] = fakeElevationAt(samplePosition(target, col, row).lon) + this.offsetM;
            }
        }
        return new ElevationGrid(target, values, 'zero');
    }
}
