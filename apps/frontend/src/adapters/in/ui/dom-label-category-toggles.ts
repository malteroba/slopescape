import { DomCategoryToggles } from '@/adapters/in/ui/dom-category-toggles';
import type { SetLabelCategoriesUseCase } from '@/application/usecases/set-label-categories-use-case';
import { LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';

export const LABEL_CATEGORY_NAMES: Record<LabelCategory, string> = {
    'peaks': 'Peaks',
    'places': 'Places',
    'restaurants': 'Restaurants',
    'ski-services': 'Ski services',
    'medical': 'Medical',
    'lift-stations': 'Lift stations',
    'public-transport': 'Public transport',
    'parking': 'Parking',
};

/** One switch per label category in the layer panel. */
export class DomLabelCategoryToggles extends DomCategoryToggles<LabelCategory> {
    constructor(doc: Document, setLabelCategories: Pick<SetLabelCategoriesUseCase, 'execute'>, shown: ReadonlySet<LabelCategory>) {
        super(doc, { title: 'Labels', categories: LABEL_CATEGORIES, names: LABEL_CATEGORY_NAMES, shown }, (categories) =>
            setLabelCategories.execute(categories)
        );
    }
}
