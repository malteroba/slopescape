import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { StatusView } from '@/application/ports/status-view';
import type { WelcomeView } from '@/application/ports/welcome-view';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { computeSkiAreaStatistics, isCompleteStatistics } from '@/domain/ski-area-figures';

export interface OpenSkiAreaDependencies {
    catalog: Pick<SkiAreaCatalog, 'get'>;
    loader: Pick<RegionLoader, 'begin' | 'load'>;
    skiAreaView: SkiAreaView;
    status: StatusView;
    /** The loaded terrain and region data, to compute figures OpenSkiData lacks (FR-SEARCH-013). */
    state?: Pick<ViewerState, 'terrain'>;
    /** Remembers the shown ski area and forgets one that no longer exists (FR-SEARCH-011). */
    recent?: Pick<RecentSkiAreaStore, 'add' | 'remove'>;
    /** Hidden once the ski area shows (FR-SEARCH-012). */
    welcome?: Pick<WelcomeView, 'hide'>;
}

/**
 * Shows a ski area with its lifts and runs by its stable ID (search selection, `?skiArea=` deep link, FR-SEARCH-006).
 * Resolves to whether the ski area was found and is still the current selection; then it is remembered as recent.
 */
export class OpenSkiAreaUseCase {
    constructor(private readonly deps: OpenSkiAreaDependencies) {}

    async execute(id: string): Promise<boolean> {
        const { catalog, loader, skiAreaView, status } = this.deps;
        const isCurrent = loader.begin();
        status.showLoading('ski-area');
        let area;
        try {
            area = await catalog.get(id);
        } catch (error) {
            // e.g. a recently viewed ski area that left the catalog
            this.deps.recent?.remove(id);
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return false;
        } finally {
            status.done('ski-area');
        }
        if (!isCurrent()) return false;
        // marks the start of a load in the browser console, before the duration logs of its jobs
        console.log(`Loading ski area ${area.name} (${id})`);
        this.deps.welcome?.hide();
        skiAreaView.showSkiArea(area);
        this.deps.recent?.add(area);
        await loader.load({ bbox: area.bbox, skiAreaId: id }, isCurrent);
        if (!isCompleteStatistics(area.statistics)) await this.computeStatistics(isCurrent);
        return true;
    }

    /** Only for ski areas with incomplete statistics: run lengths and elevations from the loaded lifts and runs. */
    private async computeStatistics(isCurrent: () => boolean): Promise<void> {
        const terrain = this.deps.state?.terrain;
        if (!terrain || !isCurrent()) return;
        try {
            const features = await terrain.data.skiFeatures();
            if (!features || !isCurrent()) return;
            this.deps.skiAreaView.showComputedStatistics(computeSkiAreaStatistics(features.features, terrain.model));
        } catch {
            // the runs layer reports a failed load already; the panel keeps what it has
        }
    }
}
