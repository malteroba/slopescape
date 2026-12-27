import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { StatusView } from '@/application/ports/status-view';
import type { RegionLoader } from '@/application/services/region-loader';

export interface ShowSkiAreaListDependencies {
    loader: Pick<RegionLoader, 'clear'>;
    skiAreaView: Pick<SkiAreaView, 'showSkiArea'>;
    skiAreaList: SkiAreaListView;
    status: Pick<StatusView, 'clearError'>;
    catalog: Pick<SkiAreaCatalog, 'list'>;
    store: Pick<SkiAreaListStore, 'load'>;
}

/**
 * Shows the list of ski areas instead of a region (FR-SEARCH-015): drops the shown terrain and stops pending loads. The
 * ski areas are loaded the first time and kept; after a failure the next call tries again.
 */
export class ShowSkiAreaListUseCase {
    private loaded = false;

    constructor(private readonly deps: ShowSkiAreaListDependencies) {}

    async execute(): Promise<void> {
        const { loader, skiAreaView, skiAreaList, status, catalog, store } = this.deps;
        loader.clear();
        // of the ski area or region before; the list shows its own errors
        status.clearError();
        skiAreaView.showSkiArea(undefined);
        skiAreaList.show(store.load());
        if (this.loaded) return;
        try {
            const areas = await catalog.list();
            this.loaded = true;
            skiAreaList.showAreas(areas);
        } catch (error) {
            skiAreaList.showError(error instanceof Error ? error.message : String(error));
        }
    }
}
