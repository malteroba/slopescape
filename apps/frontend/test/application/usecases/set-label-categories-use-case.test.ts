import { describe, expect, it } from 'vitest';
import type { CategoryStore } from '@/application/ports/category-store';
import { ViewerState } from '@/application/services/viewer-state';
import { SetLabelCategoriesUseCase } from '@/application/usecases/set-label-categories-use-case';
import type { LabelCategory } from '@/domain/map-data/label-category';
import { fakeLayerReloads } from '~/fakes/fake-layer-reloads';

class FakeLabelCategoryStore implements CategoryStore<LabelCategory> {
    readonly saved: LabelCategory[][] = [];
    load(): LabelCategory[] | undefined {
        return this.saved.at(-1);
    }
    save(categories: readonly LabelCategory[]): void {
        this.saved.push([...categories]);
    }
}

describe('SetLabelCategoriesUseCase', () => {
    it('shows the chosen categories, keeps them and rebuilds the layers depending on them', async () => {
        const state = new ViewerState();
        const store = new FakeLabelCategoryStore();
        const { loader, reloaded } = fakeLayerReloads();

        await new SetLabelCategoriesUseCase(state, store, loader).execute(['places']);

        expect([...state.labelCategories]).toEqual(['places']);
        expect(store.saved).toEqual([['places']]);
        expect(reloaded).toEqual(['labels', 'restaurants']);
    });

    it('does nothing when the categories are unchanged', async () => {
        const state = new ViewerState();
        const store = new FakeLabelCategoryStore();
        const { loader, reloaded } = fakeLayerReloads();

        await new SetLabelCategoriesUseCase(state, store, loader).execute(['places', 'restaurants', 'lift-stations', 'peaks']);

        expect(store.saved).toEqual([]);
        expect(reloaded).toEqual([]);
    });
});
