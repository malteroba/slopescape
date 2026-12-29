/** Speed in px/ms above which releasing a drag follows its direction instead of snapping to the nearest state. */
const FLICK_SPEED = 0.4;
/** Pointer movement in px below which a press counts as a tap. */
const TAP_SLOP = 6;
/** Space in px below the text of the card header in the peek state, the header's own padding included. */
const PEEK_PADDING = 12;
/** Height in px the full state has to add to the open one; with less to show there is no full state. */
const MIN_FULL_GAIN = 24;
/** Class of the sheet while it may be as high as the full state (`styles/sheet.css`). */
const TALL_CLASS = 'sheet-tall';
/** Pulling beyond the highest state moves the sheet only by this share of the pointer. */
const OVERPULL = 0.25;

type SheetState = 'peek' | 'open' | 'full';

/** Attribute of a details card that is first shown in the peek state instead of open. */
export const START_IN_PEEK = 'data-start-in-peek';

/** Attribute of the first part of a card's body if the peek state shows it too, below the header; it may be a link. */
export const SHOWN_IN_PEEK = 'data-shown-in-peek';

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
 * in three states: peek (only the card header), open (the whole card, at most 70 % of the screen, its body scrolling
 * below the header) and, for a card that is longer, full (up to the search field).
 * The peek can show the first part of the body too (`SHOWN_IN_PEEK`), which is a drag handle then.
 * The grabber and the card header follow the finger; releasing snaps to the nearest state or, when flicked, to the next in
 * the flick's direction. A tap on them goes one state up, from the highest back to peek; a tap outside folds the ski-area card back to peek. Pulling the details down below the peek state closes them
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
              /** On a part of the body: a tap is for its link, not for the sheet. */
              onContent: boolean;
              startY: number;
              startVisible: number;
              visible: number;
              /** Heights of the states when the drag began. */
              heights: ReadonlyMap<SheetState, number>;
              lastY: number;
              lastT: number;
              speed: number;
          }
        | undefined;
    /** From the end of a drag until the browser has sent the click that may follow. */
    private dragged = false;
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
        // contents loaded later, e.g. the weather, change the height too
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(() => {
                if (!this.drag && sheet.offsetHeight !== this.height) this.layout(false);
            }).observe(sheet);
        }
        // a drag that began on a link does not follow it
        sheet.addEventListener(
            'click',
            (event) => {
                if (!this.dragged) return;
                event.preventDefault();
                event.stopPropagation();
            },
            true
        );
        // a move down from the full state is over
        sheet.addEventListener('transitionend', (event) => {
            if (event.target === sheet && event.propertyName === 'transform' && !this.drag) this.settle();
        });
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
                if (this.state !== 'peek' && this.shown === this.elements.skiAreaCard) {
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
            this.setTall(false);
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
            this.setTall(false);
            this.height = 0;
            this.elements.root.style.setProperty('--sheet-peek', '0px');
            return;
        }
        this.layout(animate && this.drag === undefined);
    }

    private get shownInPeek(): HTMLElement | null {
        return this.shown?.querySelector<HTMLElement>(`[${SHOWN_IN_PEEK}]`) ?? null;
    }

    /** Height of the sheet that stays visible in the peek state: grabber, card header and what else is `SHOWN_IN_PEEK`. */
    private peekHeight(): number {
        const header = this.shown?.querySelector('header');
        if (!header) return 0;
        const content = this.shownInPeek;
        if (content) {
            const scrolled = content.closest('.card-body')?.scrollTop ?? 0;
            return content.getBoundingClientRect().bottom + scrolled - this.elements.sheet.getBoundingClientRect().top;
        }
        const padding = parseFloat(getComputedStyle(header).paddingBottom) || 0;
        const space = Math.max(0, PEEK_PADDING - padding);
        return header.getBoundingClientRect().bottom - this.elements.sheet.getBoundingClientRect().top + space;
    }

    /** Height of the sheet with room for the full state or without; leaves the sheet as it is. */
    private heightWhen(tall: boolean): number {
        const { sheet } = this.elements;
        const isTall = sheet.classList.contains(TALL_CLASS);
        if (tall === isTall) return sheet.offsetHeight;
        const scroller = this.shown?.querySelector<HTMLElement>('.card-body');
        const scrollTop = scroller?.scrollTop;
        sheet.classList.toggle(TALL_CLASS, tall);
        const height = sheet.offsetHeight;
        sheet.classList.toggle(TALL_CLASS, isTall);
        // a higher sheet scrolls less far
        if (scroller && scrollTop !== undefined && scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop;
        return height;
    }

    /** The states the shown card has, from the lowest to the highest, with the height each one covers. */
    private stateHeights(): Map<SheetState, number> {
        const open = this.heightWhen(false);
        const full = this.heightWhen(true);
        const heights = new Map<SheetState, number>([
            ['peek', Math.min(this.peekHeight(), open)],
            ['open', open],
        ]);
        if (full - open >= MIN_FULL_GAIN) heights.set('full', full);
        return heights;
    }

    /**
     * Height of the screen the sheet covers once it has come to rest in its state, 0 while hidden. The full state counts as
     * open: it leaves no map to centre anything in, but folding it one state does.
     */
    get coveredHeight(): number {
        if (!this.active || this.elements.sheet.hidden) return 0;
        const open = this.heightWhen(false);
        return this.state === 'peek' ? Math.min(this.peekHeight(), open) : open;
    }

    private layout(animate: boolean): void {
        const { sheet, root } = this.elements;
        if (!this.active || sheet.hidden) return;
        const start = this.visibleHeight();
        // the part of the body that the peek shows is its first one
        const scroller = this.state === 'peek' ? this.shownInPeek?.closest('.card-body') : undefined;
        if (scroller) scroller.scrollTop = 0;
        const heights = this.stateHeights();
        // the contents or the screen may have changed
        if (!heights.has(this.state)) this.state = 'open';
        root.style.setProperty('--sheet-peek', `${Math.round(this.peekHeight())}px`);
        sheet.setAttribute('data-state', this.state);
        const target = heights.get(this.state)!;
        // on its way down from the full state the sheet stays high, or its lower part would be empty (`settle`)
        const comesDown = animate && sheet.classList.contains(TALL_CLASS) && start - target >= 1;
        this.setTall(this.state === 'full' || comesDown);
        this.height = sheet.offsetHeight;
        if (animate) this.keepTopEdge(start);
        this.moveTo(target, animate);
    }

    /** At rest below the full state the sheet is only as high as the open one, so that its body scrolls to the end. */
    private settle(): void {
        const { sheet } = this.elements;
        if (sheet.hidden || this.state === 'full' || !sheet.classList.contains(TALL_CLASS)) return;
        this.layout(false);
    }

    private setTall(tall: boolean): void {
        this.elements.sheet.classList.toggle(TALL_CLASS, tall);
    }

    /** Height of the sheet on the screen right now, also in the middle of a move, 0 for one that was hidden. */
    private visibleHeight(): number {
        return Math.max(0, this.height - this.currentOffset());
    }

    private currentOffset(): number {
        const { sheet } = this.elements;
        return sheet.getBoundingClientRect().top - sheet.offsetTop;
    }

    /**
     * Another height of the sheet (other contents, the full state) would make its top edge jump before it moves: puts the edge
     * back to where it was, `visible` above the bottom of the screen, so the animation starts there. A hidden sheet starts
     * below the screen.
     */
    private keepTopEdge(visible: number): void {
        const { sheet } = this.elements;
        // below a pixel: rounding
        if (Math.abs(sheet.offsetHeight - visible - this.currentOffset()) < 1) return;
        this.moveTo(visible, false);
        // applies the style before the transition is switched on again
        void sheet.offsetHeight;
    }

    /** Moves the sheet so that `visible` px of it are on the screen. */
    private moveTo(visible: number, animate: boolean): void {
        const { sheet } = this.elements;
        sheet.classList.toggle('sheet-animate', animate);
        sheet.style.transform = `translateY(${sheet.offsetHeight - visible}px)`;
    }

    /** The grabber and the card header drag the sheet, in the peek also what it shows of the body, which scrolls natively otherwise; buttons stay buttons. */
    private onPointerDown(event: PointerEvent): void {
        const target = event.target as Element;
        if (this.drag) return;
        const onContent = this.state === 'peek' && target.closest(`[${SHOWN_IN_PEEK}]`) !== null;
        if (!onContent && (target.closest('button, a') || !target.closest('.sheet-grabber, header'))) return;
        const heights = this.stateHeights();
        const visible = heights.get(this.state) ?? heights.get('open')!;
        this.drag = {
            id: event.pointerId,
            fromPeek: this.state === 'peek',
            onContent,
            startY: event.clientY,
            startVisible: visible,
            visible,
            heights,
            lastY: event.clientY,
            lastT: event.timeStamp,
            speed: 0,
        };
        // it would take the click from a link
        if (!onContent) this.elements.sheet.setPointerCapture?.(event.pointerId);
        this.moveTo(visible, false);
    }

    private onPointerMove(event: PointerEvent): void {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        const { sheet } = this.elements;
        if (drag.onContent && Math.abs(event.clientY - drag.startY) >= TAP_SLOP && sheet.hasPointerCapture?.(drag.id) === false) {
            sheet.setPointerCapture(drag.id);
        }
        const dt = event.timeStamp - drag.lastT;
        // smoothed speed of the last moves, positive downwards
        if (dt > 0) drag.speed = 0.6 * ((event.clientY - drag.lastY) / dt) + 0.4 * drag.speed;
        drag.lastY = event.clientY;
        drag.lastT = event.timeStamp;
        const visible = drag.startVisible + drag.startY - event.clientY;
        const highest = Math.max(...drag.heights.values());
        drag.visible = visible > highest ? highest + (visible - highest) * OVERPULL : visible;
        if (drag.heights.has('full') && drag.visible > drag.heights.get('open')!) {
            this.setTall(true);
            this.height = sheet.offsetHeight;
        }
        this.moveTo(drag.visible, false);
    }

    private onPointerUp(event: PointerEvent, cancelled = false): void {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        this.drag = undefined;
        const moved = Math.abs(event.clientY - drag.startY);
        const dismissible = this.shown === this.elements.detailsCard;
        const heights = [...this.stateHeights()];
        const [, peek] = heights[0]!;
        if (moved >= TAP_SLOP) {
            this.dragged = true;
            setTimeout(() => (this.dragged = false));
        }
        if (cancelled || (drag.onContent && moved < TAP_SLOP)) {
            // keep the state
        } else if (moved < TAP_SLOP) {
            const next = heights.findIndex(([state]) => state === this.state) + 1;
            this.state = heights[next % heights.length]![0];
        } else if (Math.abs(drag.speed) > FLICK_SPEED) {
            if (drag.speed < 0) this.state = (heights.find(([, height]) => height > drag.visible) ?? heights.at(-1)!)[0];
            else if (dismissible && drag.fromPeek) return this.onDismiss();
            else this.state = (heights.findLast(([, height]) => height < drag.visible) ?? heights[0]!)[0];
        } else if (dismissible && drag.visible < peek / 2) {
            return this.onDismiss();
        } else {
            const distance = ([, height]: [SheetState, number]): number => Math.abs(height - drag.visible);
            this.state = heights.reduce((nearest, entry) => (distance(entry) < distance(nearest) ? entry : nearest))[0];
        }
        this.layout(true);
    }
}
