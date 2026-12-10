import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { BBox } from '@/domain/geo';

/** Damüls-Mellau (Vorarlberg), the default region of the first milestone. */
export const DEFAULT_REGION: BBox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

export class HardcodedRegionSelector {
    constructor(
        private readonly selectRegion: Pick<SelectRegionUseCase, 'execute'>,
        private readonly bbox: BBox = DEFAULT_REGION
    ) {}

    start(): Promise<void> {
        return this.selectRegion.execute(this.bbox);
    }
}
