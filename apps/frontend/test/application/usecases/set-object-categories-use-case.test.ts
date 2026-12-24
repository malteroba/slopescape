import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { SetObjectCategoriesUseCase } from '@/application/usecases/set-object-categories-use-case';
import { OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/settings/object-category';
import { fakeLayerReloads } from '~/fakes/fake-layer-reloads';

function setup(): { useCase: SetObjectCategoriesUseCase; state: ViewerState; saved: ObjectCategory[][]; reloaded: string[] } {
    const state = new ViewerState();
    const saved: ObjectCategory[][] = [];
    const { loader, reloaded } = fakeLayerReloads();
    const useCase = new SetObjectCategoriesUseCase(
        state,
        { load: () => undefined, save: (categories) => void saved.push([...categories]) },
        loader
    );
    return { useCase, state, saved, reloaded };
}

describe('SetObjectCategoriesUseCase (FR-FEAT-006)', () => {
    it('keeps the chosen categories and updates all layers of the changed ones only', async () => {
        const { useCase, state, saved, reloaded } = setup();
        const withoutForests = OBJECT_CATEGORIES.filter((category) => category !== 'forests');

        await useCase.execute(withoutForests);

        expect([...state.objectCategories]).toEqual(withoutForests);
        expect(saved).toEqual([withoutForests]);
        expect(reloaded).toEqual(['forest', 'trees']);
    });

    it('does nothing when the categories are unchanged', async () => {
        const { useCase, saved, reloaded } = setup();

        await useCase.execute([...OBJECT_CATEGORIES].reverse());

        expect(saved).toEqual([]);
        expect(reloaded).toEqual([]);
    });
});
