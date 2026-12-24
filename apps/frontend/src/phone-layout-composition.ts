import { lockPagePanning } from '@/adapters/in/ui/page-panning-lock';
import { trackVisualViewportHeight } from '@/adapters/in/ui/visual-viewport-height';
import { DomBottomSheet } from '@/adapters/out/dom/dom-bottom-sheet';
import type { VisibleArea } from '@/domain/view/centre-view';
import { byId } from './page-element';

/**
 * Phones and narrow windows: the cards go into a bottom sheet. `visibleMapArea` is the map between the search field and
 * the sheet, for the selected flag (FR-CAM-009); undefined on wide screens, which keep the view.
 */
export function createPhoneLayout(closeDetails: () => void): { visibleMapArea: () => VisibleArea | undefined } {
    trackVisualViewportHeight(window, document.documentElement);
    lockPagePanning(document);
    // same query as in `styles/`
    const compactLayout = window.matchMedia('(max-width: 768px), (pointer: coarse)');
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
            if (!compactLayout.matches) return undefined;
            const { left, right, bottom } = byId('viewport').getBoundingClientRect();
            return { left, right, top: byId('search').getBoundingClientRect().bottom, bottom: bottom - bottomSheet.coveredHeight };
        },
    };
}
