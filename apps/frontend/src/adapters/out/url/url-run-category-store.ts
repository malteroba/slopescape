import { type UrlWindow, readParam, replaceParam } from '@/adapters/out/url/url-param';
import type { RunCategoryStore } from '@/application/ports/run-category-store';
import { DEFAULT_RUN_CATEGORIES, RUN_CATEGORIES, type RunCategory, orderedRunCategories } from '@/domain/run-category';

export const RUNS_PARAM = 'runs';

/**
 * Keeps the shown run categories in the URL (FR-FEAT-013): `?runs=pistes,nordic`, `?runs=` for none, left out for
 * the default. Unknown values are ignored. Switching replaces the history entry; the other parameters are kept.
 */
export class UrlRunCategoryStore implements RunCategoryStore {
    constructor(private readonly window: UrlWindow) {}

    load(): RunCategory[] | undefined {
        const value = readParam(this.window, RUNS_PARAM);
        if (value === null) return undefined;
        const names = value.split(',').map((name) => name.trim());
        return RUN_CATEGORIES.filter((category) => names.includes(category));
    }

    save(categories: readonly RunCategory[]): void {
        const value = orderedRunCategories(categories).join(',');
        replaceParam(this.window, RUNS_PARAM, value === orderedRunCategories(DEFAULT_RUN_CATEGORIES).join(',') ? undefined : value);
    }
}
