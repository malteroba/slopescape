import type { KeyFigure } from '@/domain/feature-info/feature-info';

/** Large figures with their labels below, side by side (the ski-area card and the details of a lift or run). */
export function keyFigureList(doc: Document, figures: readonly KeyFigure[]): HTMLElement {
    const list = doc.createElement('ul');
    list.className = 'key-figures';
    const span = (className: string, text: string): HTMLElement => {
        const element = doc.createElement('span');
        element.className = className;
        element.textContent = text;
        return element;
    };
    for (const { label, value } of figures) {
        const item = doc.createElement('li');
        item.append(span('key-figure-value', value), ' ', span('key-figure-label', label));
        list.append(item);
    }
    return list;
}
