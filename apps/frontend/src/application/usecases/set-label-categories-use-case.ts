import type { CategoryStore } from '@/application/ports/category-store';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import { inOrder } from '@/domain/shared/category-order';

/** Shows the flags and pins of the chosen categories (peaks, places, restaurants, ski services, …): keeps them and rebuilds their layers. */
export class SetLabelCategoriesUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly store: CategoryStore<LabelCategory>,
        private readonly loader: Pick<RegionLoader, 'reloadLayer'>,
        private readonly layerIds: readonly string[]
    ) {}

    async execute(categories: Iterable<LabelCategory>): Promise<void> {
        const next = inOrder(LABEL_CATEGORIES, categories);
        if (next.join(',') === inOrder(LABEL_CATEGORIES, this.state.labelCategories).join(',')) return;
        this.state.labelCategories = new Set(next);
        this.store.save(next);
        await Promise.all(this.layerIds.map((id) => this.loader.reloadLayer(id)));
    }
}
