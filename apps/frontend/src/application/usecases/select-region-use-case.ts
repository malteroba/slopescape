import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { WelcomeView } from '@/application/ports/welcome-view';
import type { RegionLoader } from '@/application/services/region-loader';
import type { BBox } from '@/domain/shared/geo';

/** Shows a region given by its bounding box (`?bbox=` during development). */
export class SelectRegionUseCase {
    constructor(
        private readonly loader: Pick<RegionLoader, 'begin' | 'load'>,
        private readonly skiAreaView: SkiAreaView,
        private readonly welcome?: Pick<WelcomeView, 'hide'>,
        private readonly skiAreaList?: Pick<SkiAreaListView, 'hide'>
    ) {}

    execute(bbox: BBox): Promise<void> {
        const ticket = this.loader.begin();
        this.welcome?.hide();
        this.skiAreaList?.hide();
        this.skiAreaView.showSkiArea(undefined);
        return this.loader.load({ bbox }, ticket);
    }
}
