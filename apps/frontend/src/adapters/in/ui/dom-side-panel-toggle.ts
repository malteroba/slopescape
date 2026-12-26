import { faChevronRight } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';

/**
 * The handle that opens and closes the ski-area card where it is a side sheet (tablets, medium windows; FR-SEARCH-020). It
 * only keeps the state, as the class `side-panel-open` of `root`; `styles/side-sheet.css` decides at which sizes the handle
 * shows and the state counts. Closed at first; another ski area keeps the state.
 */
export class DomSidePanelToggle {
    private open = false;

    constructor(
        private readonly button: HTMLElement,
        private readonly root: HTMLElement,
        panelId: string
    ) {
        button.setAttribute('aria-controls', panelId);
        button.append(createIcon(button.ownerDocument, faChevronRight));
        button.addEventListener('click', () => this.setOpen(!this.open));
        this.setOpen(false);
    }

    private setOpen(open: boolean): void {
        this.open = open;
        this.root.classList.toggle('side-panel-open', open);
        this.button.setAttribute('aria-expanded', String(open));
        this.button.setAttribute('aria-label', open ? 'Hide the ski area details' : 'Show the ski area details');
    }
}
