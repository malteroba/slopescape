import type { CategoryStore } from '@/application/ports/category-store';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { inOrder } from '@/domain/category-order';
import { LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';

/** Shows the flags of the chosen categories (peaks, places): keeps them and rebuilds the labels layer. */
export class SetLabelCategoriesUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly store: CategoryStore<LabelCategory>,
        private readonly loader: Pick<RegionLoader, 'reloadLayer'>,
        private readonly layerId: string
    ) {}

    async execute(categories: Iterable<LabelCategory>): Promise<void> {
        const next = inOrder(LABEL_CATEGORIES, categories);
        if (next.join(',') === inOrder(LABEL_CATEGORIES, this.state.labelCategories).join(',')) return;
        this.state.labelCategories = new Set(next);
        this.store.save(next);
        await this.loader.reloadLayer(this.layerId);
    }
}
