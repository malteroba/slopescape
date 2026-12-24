import { UrlCategoryStore } from '@/adapters/out/url/url-category-store';
import type { UrlWindow } from '@/adapters/out/url/url-param';
import { DEFAULT_RUN_CATEGORIES, RUN_CATEGORIES, type RunCategory } from '@/domain/ski/run-category';

export const RUNS_PARAM = 'runs';

/** Keeps the shown run categories in `?runs=` (FR-FEAT-013). */
export class UrlRunCategoryStore extends UrlCategoryStore<RunCategory> {
    constructor(window: UrlWindow) {
        super(window, RUNS_PARAM, RUN_CATEGORIES, DEFAULT_RUN_CATEGORIES);
    }
}
