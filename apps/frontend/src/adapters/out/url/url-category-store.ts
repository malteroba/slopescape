import { type UrlWindow, readParam, replaceParam } from '@/adapters/out/url/url-param';
import type { CategoryStore } from '@/application/ports/category-store';
import { inOrder } from '@/domain/shared/category-order';

/**
 * Keeps shown categories in a URL parameter: `?runs=pistes,nordic`, `?runs=` for none, left out for the default.
 * Unknown values are ignored. Switching replaces the history entry; the other parameters are kept.
 */
export class UrlCategoryStore<C extends string> implements CategoryStore<C> {
    constructor(
        private readonly window: UrlWindow,
        private readonly param: string,
        private readonly all: readonly C[],
        private readonly defaults: readonly C[]
    ) {}

    load(): C[] | undefined {
        const value = readParam(this.window, this.param);
        if (value === null) return undefined;
        const names = value.split(',').map((name) => name.trim());
        return this.all.filter((category) => names.includes(category));
    }

    save(categories: readonly C[]): void {
        const value = inOrder(this.all, categories).join(',');
        replaceParam(this.window, this.param, value === inOrder(this.all, this.defaults).join(',') ? undefined : value);
    }
}
