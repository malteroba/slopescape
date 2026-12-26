import { DomSidePanelToggle } from '@/adapters/in/ui/dom-side-panel-toggle';
import { trackElementHeight } from '@/adapters/in/ui/element-height';
import { lockPagePanning } from '@/adapters/in/ui/page-panning-lock';
import { trackVisualViewportHeight } from '@/adapters/in/ui/visual-viewport-height';
import { DomBottomSheet } from '@/adapters/out/dom/dom-bottom-sheet';
import type { VisibleArea } from '@/domain/view/centre-view';
import { byId } from './page-element';

/**
 * Phones and narrow windows: the cards go into a bottom sheet; above that the ski-area card is a side sheet up to 1199 px
 * (`styles/side-sheet.css`). `visibleMapArea` is the map that search field and cards leave free, for the selected flag
 * (FR-CAM-009); undefined with a mouse on larger screens, which keep the view.
 */
export function createPhoneLayout(closeDetails: () => void): { visibleMapArea: () => VisibleArea | undefined } {
    trackVisualViewportHeight(window, document.documentElement);
    trackElementHeight(byId('attribution'), document.documentElement, '--attribution-height');
    lockPagePanning(document);
    // same query as in `styles/`
    const compactLayout = window.matchMedia('(max-width: 699px), ((pointer: coarse) and (max-height: 499px))');
    const touch = window.matchMedia('(pointer: coarse)');
    new DomSidePanelToggle(byId('panel-toggle'), document.body, 'ski-area-info');
    const bottomSheet = new DomBottomSheet(
        {
            sheet: byId('sheet'),
            home: byId('cards'),
            skiAreaCard: byId('ski-area-info'),
            detailsCard: byId('feature-details'),
            root: document.documentElement,
        },
        closeDetails
    );
    bottomSheet.setActive(compactLayout.matches);
    compactLayout.addEventListener('change', (event) => bottomSheet.setActive(event.matches));
    return {
        visibleMapArea: () => {
            if (!compactLayout.matches && !touch.matches) return undefined;
            const { left, right, top, bottom } = byId('viewport').getBoundingClientRect();
            const search = byId('search').getBoundingClientRect();
            if (compactLayout.matches) return { left, right, top: search.bottom, bottom: bottom - bottomSheet.coveredHeight };
            // beside the column of the cards, and below the search field where it is wider than that column
            const cards = byId('cards').getBoundingClientRect();
            return { left: cards.right, right, top: search.right > cards.right ? search.bottom : top, bottom };
        },
    };
}
