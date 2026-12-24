import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { StatusView } from '@/application/ports/status-view';
import type { WelcomeView } from '@/application/ports/welcome-view';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { computeSkiAreaStatistics, isCompleteStatistics } from '@/domain/ski-areas/ski-area-figures';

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
    /** The list of ski areas, hidden likewise (FR-SEARCH-015). */
    skiAreaList?: Pick<SkiAreaListView, 'hide'>;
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
        this.deps.skiAreaList?.hide();
        skiAreaView.showSkiArea(area);
        this.deps.recent?.add(area);
        await loader.load({ bbox: area.bbox, skiAreaId: id, ...(area.runConvention && { runConvention: area.runConvention }) }, isCurrent);
        await this.computeStatistics(isCompleteStatistics(area.statistics), isCurrent);
        return true;
    }

    /**
     * Run lengths and elevations from the loaded lifts and runs, for what the statistics lack, and the lengths of the
     * runs with an estimated difficulty (Q11), which OpenSkiData counts as `other`. With complete statistics and every
     * difficulty mapped, nothing is computed.
     */
    private async computeStatistics(complete: boolean, isCurrent: () => boolean): Promise<void> {
        const terrain = this.deps.state?.terrain;
        if (!terrain || !isCurrent()) return;
        try {
            // estimated once in the geometry worker, shared with the runs layer (ADR-0032)
            const features = await terrain.data.skiFeaturesOnTerrain();
            if (!features || !isCurrent()) return;
            const estimated = features.features;
            const measured = complete ? estimated.filter((feature) => feature.kind === 'run' && feature.difficultyEstimate) : estimated;
            if (complete && measured.length === 0) return;
            this.deps.skiAreaView.showComputedStatistics(computeSkiAreaStatistics(measured, terrain.model));
        } catch {
            // the runs layer reports a failed load already; the panel keeps what it has
        }
    }
}
