import type { UrlWindow } from '@/adapters/out/url/url-texture-mode-store';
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
        const value = new URL(this.window.location.href).searchParams.get(RUNS_PARAM);
        if (value === null) return undefined;
        const names = value.split(',').map((name) => name.trim());
        return orderedRunCategories(RUN_CATEGORIES.filter((category) => names.includes(category)));
    }

    save(categories: readonly RunCategory[]): void {
        const url = new URL(this.window.location.href);
        const ordered = orderedRunCategories(categories);
        if (ordered.join(',') === orderedRunCategories(DEFAULT_RUN_CATEGORIES).join(',')) url.searchParams.delete(RUNS_PARAM);
        else url.searchParams.set(RUNS_PARAM, ordered.join(','));
        if (url.href !== this.window.location.href) this.window.history.replaceState(this.window.history.state, '', url);
    }
}
