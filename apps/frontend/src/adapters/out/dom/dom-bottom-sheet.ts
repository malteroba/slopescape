/** Speed in px/ms above which releasing a drag follows its direction instead of snapping to the nearest state. */
const FLICK_SPEED = 0.4;
/** Pointer movement in px below which a press counts as a tap. */
const TAP_SLOP = 6;
/** Space in px below the text of the card header in the peek state, the header's own padding included. */
const PEEK_PADDING = 12;
/** Pulling beyond the open state moves the sheet only by this share of the pointer. */
const OVERPULL = 0.25;

type SheetState = 'peek' | 'open';

/** Attribute of a details card that is first shown in the peek state instead of open. */
export const START_IN_PEEK = 'data-start-in-peek';
/** Attribute of a part of a card that the peek state shows below the header, such as the progress of a load. */
export const IN_PEEK = 'data-in-peek';

export interface DomBottomSheetElements {
    /** The sheet: a grabber (`.sheet-grabber`) and a body (`.sheet-body`) taking the cards. */
    sheet: HTMLElement;
    /** Where the cards live on wide screens. */
    home: HTMLElement;
    /** The ski-area card (FR-SEARCH-013), shown in the sheet while nothing is selected; none on the map of ski areas. */
    skiAreaCard?: HTMLElement;
    /** The details of the selected lift, run or restaurant (FR-FEAT-008) or the ski area chosen on the map (FR-SEARCH-017); takes the sheet while shown. */
    detailsCard: HTMLElement;
    /** Gets `--sheet-peek`, the height the sheet covers in the peek state, to keep layers and attribution above it. */
    root: HTMLElement;
}

/**
 * The bottom sheet of phones: shows one card at a time (the details of a selected lift, run or restaurant, else the ski area),
 * in two states: peek (only the card header) and open (the whole card, at most 70 % of the screen, its body scrolling
 * below the header).
 * The grabber and the card header follow the finger; releasing snaps to the nearer state or, when flicked, in the
 * flick's direction. A tap on them toggles the state; a tap outside folds the open ski-area card back to peek. Pulling the details down below the peek state closes them
 * (`onDismiss`), as does their ×. Selecting a restaurant, stop, … opens the sheet, a lift or run shows in peek (`START_IN_PEEK`); closing it
 * returns to the ski area in peek.
 * The cards are moved into the sheet while it is active and back `home` otherwise.
 */
export class DomBottomSheet {
    private readonly body: HTMLElement;
    private state: SheetState = 'peek';
    private active = false;
    private shown: HTMLElement | undefined;
    /** Height of the sheet at the last layout, 0 while hidden. */
    private height = 0;
    private drag:
        | {
              id: number;
              fromPeek: boolean;
              startY: number;
              startOffset: number;
              offset: number;
              lastY: number;
              lastT: number;
              speed: number;
          }
        | undefined;
    private readonly observer: MutationObserver;

    constructor(
        private readonly elements: DomBottomSheetElements,
        private readonly onDismiss: () => void
    ) {
        const { sheet, detailsCard, skiAreaCard } = elements;
        this.body = sheet.querySelector<HTMLElement>('.sheet-body')!;
        sheet.hidden = true;
        sheet.addEventListener('pointerdown', (event) => this.onPointerDown(event));
        sheet.addEventListener('pointermove', (event) => this.onPointerMove(event));
        sheet.addEventListener('pointerup', (event) => this.onPointerUp(event));
        sheet.addEventListener('pointercancel', (event) => this.onPointerUp(event, true));
        this.observer = new MutationObserver((records) => this.onCardsChanged(records));
        for (const card of skiAreaCard ? [skiAreaCard, detailsCard] : [detailsCard]) {
            this.observer.observe(card, { attributes: true, attributeFilter: ['hidden'], childList: true });
        }
        sheet.ownerDocument.defaultView?.addEventListener('resize', () => this.layout(false));
        // a tap outside the open ski-area card folds it back to peek (the details close via the map's selection)
        let outside: { id: number; x: number; y: number } | undefined;
        sheet.ownerDocument.addEventListener(
            'pointerdown',
            (event) => {
                outside = sheet.contains(event.target as Node) ? undefined : { id: event.pointerId, x: event.clientX, y: event.clientY };
            },
            true
        );
        sheet.ownerDocument.addEventListener(
            'pointerup',
            (event) => {
                const start = outside;
                outside = undefined;
                if (!start || start.id !== event.pointerId) return;
                if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= TAP_SLOP) return;
                if (this.state === 'open' && this.shown === this.elements.skiAreaCard) {
                    this.state = 'peek';
                    this.layout(true);
                }
            },
            true
        );
    }

    /** Moves the cards into the sheet (`true`, phones) or back home (wide screens). */
    setActive(active: boolean): void {
        if (active === this.active) return;
        this.active = active;
        const { sheet, home, skiAreaCard, detailsCard } = this.elements;
        (active ? this.body : home).append(...(skiAreaCard ? [skiAreaCard] : []), detailsCard);
        this.state = this.initialState();
        this.shown = undefined;
        if (!active) {
            sheet.hidden = true;
            this.height = 0;
            this.elements.root.style.removeProperty('--sheet-peek');
        }
        this.update(false);
    }

    private onCardsChanged(records: MutationRecord[]): void {
        if (!this.active) return;
        const { detailsCard } = this.elements;
        const detailsChanged = records.some((record) => record.target === detailsCard);
        // a newly selected restaurant, stop, … opens the sheet, a lift or run shows in peek; closing it returns to the ski area in peek
        if (detailsChanged) this.state = this.initialState();
        this.update(true);
    }

    /** The state after the cards changed: new details open, unless they ask for the peek; the ski area starts in peek. */
    private initialState(): SheetState {
        const { detailsCard } = this.elements;
        return detailsCard.hidden || detailsCard.hasAttribute(START_IN_PEEK) ? 'peek' : 'open';
    }

    /** Shows the card to show, or hides the sheet without one. */
    private update(animate: boolean): void {
        if (!this.active) return;
        const { sheet, skiAreaCard, detailsCard } = this.elements;
        const card = !detailsCard.hidden ? detailsCard : skiAreaCard?.hidden === false ? skiAreaCard : undefined;
        if (card !== this.shown) {
            if (card !== undefined && card === skiAreaCard && this.shown === undefined) this.state = 'peek';
            this.shown = card;
            // the card's body scrolls, its header stays as the handle
            const scroller = card?.querySelector<HTMLElement>('.card-body');
            if (scroller) scroller.scrollTop = 0;
        }
        sheet.hidden = card === undefined;
        if (!card) {
            this.height = 0;
            this.elements.root.style.setProperty('--sheet-peek', '0px');
            return;
        }
        this.layout(animate && this.drag === undefined);
    }

    /** Height of the sheet that stays visible in the peek state: grabber and card header, and what is marked `IN_PEEK`. */
    private peekHeight(): number {
        const header = this.shown?.querySelector('header');
        if (!header) return 0;
        const top = this.elements.sheet.getBoundingClientRect().top;
        const inPeek = this.shown?.querySelector(`[${IN_PEEK}]`);
        if (inPeek) return inPeek.getBoundingClientRect().bottom - top + PEEK_PADDING;
        const padding = parseFloat(getComputedStyle(header).paddingBottom) || 0;
        const space = Math.max(0, PEEK_PADDING - padding);
        return header.getBoundingClientRect().bottom - top + space;
    }

    /** Offset of the sheet below its open position in the peek state. */
    private peekOffset(): number {
        return Math.max(0, this.elements.sheet.offsetHeight - this.peekHeight());
    }

    /** Height of the screen the sheet covers once it has come to rest in its state, 0 while hidden. */
    get coveredHeight(): number {
        const { sheet } = this.elements;
        if (!this.active || sheet.hidden) return 0;
        return this.state === 'open' ? sheet.offsetHeight : sheet.offsetHeight - this.peekOffset();
    }

    private layout(animate: boolean): void {
        if (!this.active || this.elements.sheet.hidden) return;
        this.elements.root.style.setProperty('--sheet-peek', `${Math.round(this.peekHeight())}px`);
        this.elements.sheet.setAttribute('data-state', this.state);
        if (animate) this.keepTopEdge();
        this.height = this.elements.sheet.offsetHeight;
        this.moveTo(this.state === 'open' ? 0 : this.peekOffset(), animate);
    }

    /**
     * Other contents change the height of the sheet at once, which would make its top edge jump before it moves: puts the
     * edge back to where it was (also in the middle of a move), so the animation starts there. A hidden sheet starts below
     * the screen.
     */
    private keepTopEdge(): void {
        const { sheet } = this.elements;
        const offset = sheet.getBoundingClientRect().top - sheet.offsetTop;
        const visible = Math.max(0, this.height - offset);
        const start = sheet.offsetHeight - visible;
        // below a pixel: rounding
        if (Math.abs(start - offset) < 1) return;
        this.moveTo(start, false);
        // applies the style before the transition is switched on again
        void sheet.offsetHeight;
    }

    private moveTo(offset: number, animate: boolean): void {
        const { sheet } = this.elements;
        sheet.classList.toggle('sheet-animate', animate);
        sheet.style.transform = `translateY(${offset}px)`;
    }

    /** The grabber and the card header drag the sheet; the body scrolls natively, its buttons stay buttons. */
    private onPointerDown(event: PointerEvent): void {
        const target = event.target as Element;
        if (this.drag || target.closest('button, a') || !target.closest('.sheet-grabber, header')) return;
        const offset = this.state === 'open' ? 0 : this.peekOffset();
        this.drag = {
            id: event.pointerId,
            fromPeek: this.state === 'peek',
            startY: event.clientY,
            startOffset: offset,
            offset,
            lastY: event.clientY,
            lastT: event.timeStamp,
            speed: 0,
        };
        this.elements.sheet.setPointerCapture?.(event.pointerId);
        this.moveTo(offset, false);
    }

    private onPointerMove(event: PointerEvent): void {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        const dt = event.timeStamp - drag.lastT;
        // smoothed speed of the last moves, positive downwards
        if (dt > 0) drag.speed = 0.6 * ((event.clientY - drag.lastY) / dt) + 0.4 * drag.speed;
        drag.lastY = event.clientY;
        drag.lastT = event.timeStamp;
        const offset = drag.startOffset + event.clientY - drag.startY;
        drag.offset = offset < 0 ? offset * OVERPULL : offset;
        this.moveTo(drag.offset, false);
    }

    private onPointerUp(event: PointerEvent, cancelled = false): void {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        this.drag = undefined;
        const peek = this.peekOffset();
        const moved = Math.abs(event.clientY - drag.startY);
        const dismissible = this.shown === this.elements.detailsCard;
        if (cancelled) {
            // keep the state
        } else if (moved < TAP_SLOP) {
            this.state = this.state === 'open' ? 'peek' : 'open';
        } else if (Math.abs(drag.speed) > FLICK_SPEED) {
            if (drag.speed < 0) this.state = 'open';
            else if (dismissible && drag.fromPeek) return this.onDismiss();
            else this.state = 'peek';
        } else if (dismissible && drag.offset > peek + this.peekHeight() / 2) {
            return this.onDismiss();
        } else {
            this.state = drag.offset < peek / 2 ? 'open' : 'peek';
        }
        this.layout(true);
    }
}
