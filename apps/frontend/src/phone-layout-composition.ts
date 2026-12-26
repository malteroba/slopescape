import { DomSidePanelToggle } from '@/adapters/in/ui/dom-side-panel-toggle';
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
            // beside the column of the search field and the cards
            if (!compactLayout.matches) return { left: byId('search').getBoundingClientRect().right, right, top, bottom };
            return { left, right, top: byId('search').getBoundingClientRect().bottom, bottom: bottom - bottomSheet.coveredHeight };
        },
    };
}
