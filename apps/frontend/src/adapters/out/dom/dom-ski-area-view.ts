import type { SkiAreaView } from '@/application/ports/ski-area-view';
import { type SkiArea, skiAreaLabel } from '@/domain/ski-area';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';

/** Shows the ski area's label in the search field and the excerpt hint below it. */
export class DomSkiAreaView implements SkiAreaView {
    constructor(
        private readonly searchBox: { showText(text: string): void },
        private readonly hint: HTMLElement
    ) {}

    showSkiArea(area: SkiArea | undefined): void {
        this.searchBox.showText(area ? skiAreaLabel(area) : '');
        this.hint.textContent = area?.isExcerpt ? EXCERPT_HINT : '';
        this.hint.hidden = !area?.isExcerpt;
    }
}
