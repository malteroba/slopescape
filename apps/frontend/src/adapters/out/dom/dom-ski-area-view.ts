import type { SkiAreaView } from '@/application/ports/ski-area-view';
import { type SkiArea, skiAreaLabel } from '@/domain/ski-area';

export const EXCERPT_HINT = 'Large ski area – only an excerpt around the lifts is shown.';
export const APP_TITLE = 'SlopeScape';

/** Shows the ski area's label in the search field, the excerpt hint below it and its name as tab title (FR-SEARCH-010). */
export class DomSkiAreaView implements SkiAreaView {
    constructor(
        private readonly searchBox: { showText(text: string): void },
        private readonly hint: HTMLElement,
        private readonly page: { title: string }
    ) {}

    showSkiArea(area: SkiArea | undefined): void {
        this.page.title = area ? `${area.name} – ${APP_TITLE}` : APP_TITLE;
        this.searchBox.showText(area ? skiAreaLabel(area) : '');
        this.hint.textContent = area?.isExcerpt ? EXCERPT_HINT : '';
        this.hint.hidden = !area?.isExcerpt;
    }
}
