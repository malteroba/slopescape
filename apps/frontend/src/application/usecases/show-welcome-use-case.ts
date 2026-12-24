import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { WelcomeView } from '@/application/ports/welcome-view';
import type { RegionLoader } from '@/application/services/region-loader';
import { POPULAR_SKI_AREA_IDS } from '@/domain/ski-areas/popular-ski-areas';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

export interface ShowWelcomeDependencies {
    loader: Pick<RegionLoader, 'clear'>;
    skiAreaView: SkiAreaView;
    welcome: WelcomeView;
    catalog: Pick<SkiAreaCatalog, 'get'>;
    skiAreaList?: Pick<SkiAreaListView, 'hide'>;
}

/**
 * Shows the start screen instead of a region (FR-SEARCH-012): drops the shown terrain and stops pending loads, then
 * offers the popular ski areas once looked up in the catalog (unknown ones are left out).
 */
export class ShowWelcomeUseCase {
    constructor(
        private readonly deps: ShowWelcomeDependencies,
        private readonly popularIds: readonly string[] = POPULAR_SKI_AREA_IDS
    ) {}

    async execute(): Promise<void> {
        const { loader, skiAreaView, welcome, catalog, skiAreaList } = this.deps;
        const isCurrent = loader.clear();
        skiAreaView.showSkiArea(undefined);
        skiAreaList?.hide();
        welcome.show({ popular: [] });
        const found = await Promise.allSettled(this.popularIds.map((id) => catalog.get(id)));
        const popular = found.flatMap((result): SkiArea[] => (result.status === 'fulfilled' ? [result.value] : []));
        // a ski area chosen meanwhile has replaced the start screen
        if (isCurrent()) welcome.show({ popular });
    }
}
