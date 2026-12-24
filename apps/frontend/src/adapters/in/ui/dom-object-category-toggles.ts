import { DomCategoryToggles } from '@/adapters/in/ui/dom-category-toggles';
import type { SetObjectCategoriesUseCase } from '@/application/usecases/set-object-categories-use-case';
import { OBJECT_CATEGORIES, type ObjectCategory } from '@/domain/settings/object-category';

export const OBJECT_CATEGORY_NAMES: Record<ObjectCategory, string> = {
    'forests': 'Forests',
    'buildings': 'Buildings',
    'water': 'Water',
    'roads': 'Roads',
    'rocks': 'Rocks',
    'avalanche-barriers': 'Avalanche barriers',
};

/** One switch per object category in the layer panel (FR-FEAT-006). */
export class DomObjectCategoryToggles extends DomCategoryToggles<ObjectCategory> {
    constructor(doc: Document, setObjectCategories: Pick<SetObjectCategoriesUseCase, 'execute'>, shown: ReadonlySet<ObjectCategory>) {
        super(doc, { title: 'Objects', categories: OBJECT_CATEGORIES, names: OBJECT_CATEGORY_NAMES, shown }, (categories) =>
            setObjectCategories.execute(categories)
        );
    }
}
