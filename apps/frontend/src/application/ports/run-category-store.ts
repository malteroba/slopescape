import type { RunCategory } from '@/domain/run-category';

/** Keeps the shown run categories, so that a link or a reload shows the same runs (FR-FEAT-013). */
export interface RunCategoryStore {
    /** The kept categories, or `undefined` for the default. */
    load(): RunCategory[] | undefined;
    save(categories: readonly RunCategory[]): void;
}
