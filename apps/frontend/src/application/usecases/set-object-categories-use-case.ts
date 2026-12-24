import type { CategoryStore } from '@/application/ports/category-store';
import type { MapLayer } from '@/application/ports/map-layer';
import type { RegionLoader } from '@/application/services/region-loader';
import type { ViewerState } from '@/application/services/viewer-state';
import { OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/settings/object-category';
import { inOrder } from '@/domain/shared/category-order';

/** Shows the objects of the chosen categories (forests, buildings, …; FR-FEAT-006): keeps them and updates the layers of the changed ones. */
export class SetObjectCategoriesUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly store: CategoryStore<ObjectCategory>,
        private readonly loader: Pick<RegionLoader, 'reloadLayer'>,
        private readonly layers: readonly Pick<MapLayer, 'id' | 'objectCategory'>[]
    ) {}

    async execute(categories: Iterable<ObjectCategory>): Promise<void> {
        const before = this.state.objectCategories;
        const next = new Set(inOrder(OBJECT_CATEGORIES, categories));
        const changed = new Set(OBJECT_CATEGORIES.filter((category) => next.has(category) !== before.has(category)));
        if (changed.size === 0) return;
        this.state.objectCategories = next;
        this.store.save([...next]);
        const layers = this.layers.filter(({ objectCategory }) => objectCategory !== undefined && changed.has(objectCategory));
        await Promise.all(layers.map(({ id }) => this.loader.reloadLayer(id)));
    }
}
