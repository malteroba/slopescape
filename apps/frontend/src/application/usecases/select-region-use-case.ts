import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { RegionLoader } from '@/application/services/region-loader';
import type { BBox } from '@/domain/geo';

/** Shows a region given by its bounding box (default region, `?bbox=` during development). */
export class SelectRegionUseCase {
    constructor(
        private readonly loader: Pick<RegionLoader, 'begin' | 'load'>,
        private readonly skiAreaView: SkiAreaView
    ) {}

    execute(bbox: BBox): Promise<void> {
        const ticket = this.loader.begin();
        this.skiAreaView.showSkiArea(undefined);
        return this.loader.load({ bbox }, ticket);
    }
}
