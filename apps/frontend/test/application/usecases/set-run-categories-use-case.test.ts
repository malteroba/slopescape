import { describe, expect, it } from 'vitest';
import type { RunCategoryStore } from '@/application/ports/run-category-store';
import { ViewerState } from '@/application/services/viewer-state';
import { SetRunCategoriesUseCase } from '@/application/usecases/set-run-categories-use-case';
import type { RunCategory } from '@/domain/run-category';

class FakeRunCategoryStore implements RunCategoryStore {
    readonly saved: RunCategory[][] = [];
    load(): RunCategory[] | undefined {
        return this.saved.at(-1);
    }
    save(categories: readonly RunCategory[]): void {
        this.saved.push([...categories]);
    }
}

describe('SetRunCategoriesUseCase (FR-FEAT-013)', () => {
    it('shows the chosen categories, keeps them and rebuilds the lifts and runs layer', async () => {
        const state = new ViewerState();
        const store = new FakeRunCategoryStore();
        const reloaded: string[] = [];

        await new SetRunCategoriesUseCase(state, store, { reloadLayer: async (id) => void reloaded.push(id) }, 'ski-features').execute([
            'nordic',
            'pistes',
        ]);

        expect([...state.runCategories]).toEqual(['pistes', 'nordic']);
        expect(store.saved).toEqual([['pistes', 'nordic']]);
        expect(reloaded).toEqual(['ski-features']);
    });

    it('does nothing when the categories are unchanged', async () => {
        const state = new ViewerState(undefined, ['pistes', 'snow_park']);
        const store = new FakeRunCategoryStore();
        const reloaded: string[] = [];

        await new SetRunCategoriesUseCase(state, store, { reloadLayer: async (id) => void reloaded.push(id) }, 'ski-features').execute([
            'snow_park',
            'pistes',
        ]);

        expect(store.saved).toEqual([]);
        expect(reloaded).toEqual([]);
    });
});
