import type { RunCategory } from '@/domain/ski/run-category';
import type { CategoryStore } from './category-store';

/** Keeps the shown run categories (FR-FEAT-013). */
export type RunCategoryStore = CategoryStore<RunCategory>;
