import { DomCategoryToggles } from '@/adapters/in/ui/dom-category-toggles';
import type { SetRunCategoriesUseCase } from '@/application/usecases/set-run-categories-use-case';
import { RUN_CATEGORIES, type RunCategory } from '@/domain/ski/run-category';

export const RUN_CATEGORY_LABELS: Record<RunCategory, string> = {
    pistes: 'Pistes',
    freeride: 'Freeride',
    snow_park: 'Snow park',
    nordic: 'Nordic',
    skitour: 'Ski touring',
    sled: 'Sledding',
    hike: 'Winter hiking',
    other: 'Other',
};

/** One switch per run category in the layer panel (FR-FEAT-013). */
export class DomRunCategoryToggles extends DomCategoryToggles<RunCategory> {
    constructor(doc: Document, setRunCategories: Pick<SetRunCategoriesUseCase, 'execute'>, shown: ReadonlySet<RunCategory>) {
        super(doc, { title: 'Runs', categories: RUN_CATEGORIES, names: RUN_CATEGORY_LABELS, shown }, (categories) =>
            setRunCategories.execute(categories)
        );
    }
}
