/**
 * A titled group of checkboxes in the layer panel, one per category (e.g. run or label categories); forwards the
 * checked categories when one is switched.
 */
export class DomCategoryToggles<C extends string> {
    readonly element: HTMLFieldSetElement;
    private readonly boxes: HTMLInputElement[];

    constructor(
        doc: Document,
        options: { title: string; categories: readonly C[]; names: Readonly<Record<C, string>>; shown: ReadonlySet<C> },
        private readonly select: (categories: C[]) => Promise<void>
    ) {
        this.element = doc.createElement('fieldset');
        this.element.className = 'layer-categories';
        const legend = doc.createElement('legend');
        legend.textContent = options.title;
        this.boxes = options.categories.map((category) => {
            const box = doc.createElement('input');
            box.type = 'checkbox';
            box.value = category;
            box.checked = options.shown.has(category);
            box.addEventListener('change', () => this.changed());
            return box;
        });
        this.element.append(
            legend,
            ...this.boxes.map((box, k) => {
                const label = doc.createElement('label');
                label.append(box, doc.createTextNode(options.names[options.categories[k]!]));
                return label;
            })
        );
    }

    private changed(): void {
        void this.select(this.boxes.filter((box) => box.checked).map((box) => box.value as C));
    }
}
