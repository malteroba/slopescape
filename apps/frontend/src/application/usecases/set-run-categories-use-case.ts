import type { RunCategoryStore } from '@/application/ports/run-category-store';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { type RunCategory, orderedRunCategories } from '@/domain/ski/run-category';

/** Shows the runs of the chosen categories (FR-FEAT-013): keeps them and rebuilds the runs layer (the lifts stay). */
export class SetRunCategoriesUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly store: RunCategoryStore,
        private readonly loader: Pick<RegionLoader, 'reloadLayers'>
    ) {}

    async execute(categories: Iterable<RunCategory>): Promise<void> {
        const next = orderedRunCategories(categories);
        if (next.join(',') === orderedRunCategories(this.state.runCategories).join(',')) return;
        this.state.runCategories = new Set(next);
        this.store.save(next);
        await this.loader.reloadLayers(({ dependsOn }) => dependsOn?.includes('run-categories') ?? false);
    }
}
