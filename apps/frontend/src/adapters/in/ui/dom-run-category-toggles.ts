import type { SetRunCategoriesUseCase } from '@/application/usecases/set-run-categories-use-case';
import { RUN_CATEGORIES, type RunCategory } from '@/domain/run-category';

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

/**
 * One checkbox per run category in the layer panel (FR-FEAT-013); forwards the checked categories to the use case.
 */
export class DomRunCategoryToggles {
    readonly element: HTMLFieldSetElement;
    private readonly boxes: HTMLInputElement[];

    constructor(
        doc: Document,
        private readonly setRunCategories: Pick<SetRunCategoriesUseCase, 'execute'>,
        shown: ReadonlySet<RunCategory>
    ) {
        this.element = doc.createElement('fieldset');
        this.element.className = 'layer-runs';
        const legend = doc.createElement('legend');
        legend.textContent = 'Runs';
        this.boxes = RUN_CATEGORIES.map((category) => {
            const box = doc.createElement('input');
            box.type = 'checkbox';
            box.value = category;
            box.checked = shown.has(category);
            box.addEventListener('change', () => this.changed());
            return box;
        });
        this.element.append(
            legend,
            ...this.boxes.map((box, k) => {
                const label = doc.createElement('label');
                label.append(box, doc.createTextNode(RUN_CATEGORY_LABELS[RUN_CATEGORIES[k]!]));
                return label;
            })
        );
    }

    private changed(): void {
        const checked = this.boxes.filter((box) => box.checked).map((box) => box.value as RunCategory);
        void this.setRunCategories.execute(checked);
    }
}
