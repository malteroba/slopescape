import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiAreaView } from '@/application/ports/ski-area-view';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { StatusView } from '@/application/ports/status-view';
import type { RegionLoader } from '@/application/services/region-loader';

export interface OpenSkiAreaDependencies {
    catalog: Pick<SkiAreaCatalog, 'get'>;
    features: SkiFeatureRepository;
    loader: Pick<RegionLoader, 'begin' | 'load'>;
    skiAreaView: SkiAreaView;
    status: StatusView;
}

/** Shows a ski area with its lifts and runs by its stable ID (search selection, `?skiArea=` deep link, FR-SEARCH-006). */
export class OpenSkiAreaUseCase {
    constructor(private readonly deps: OpenSkiAreaDependencies) {}

    async execute(id: string): Promise<void> {
        const { catalog, features, loader, skiAreaView, status } = this.deps;
        const isCurrent = loader.begin();
        status.showLoading('ski-area');
        let area;
        try {
            area = await catalog.get(id);
        } catch (error) {
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        }
        if (!isCurrent()) return;
        skiAreaView.showSkiArea(area);
        await loader.load(area.bbox, isCurrent, features.load(id));
    }
}
