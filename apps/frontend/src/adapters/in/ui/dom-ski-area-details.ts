import { faChevronRight, faCube } from '@fortawesome/free-solid-svg-icons';
import { SKI_AREA_PARAM } from '@/adapters/in/url/url-region-selector';
import { DomBottomSheet, START_IN_PEEK } from '@/adapters/out/dom/dom-bottom-sheet';
import type { SkiAreaSnow, SkiAreaStar, SkiAreaWeather } from '@/adapters/out/dom/dom-ski-area-view';
import { createIcon } from '@/adapters/out/dom/icons';
import { renderSkiAreaCard } from '@/adapters/out/dom/ski-area-card';
import type { UnitSystem } from '@/domain/shared/units';
import type { SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import type { RunColors } from '@/domain/style/rendering-style';
import { ModalDialog } from './modal-dialog';

export interface DomSkiAreaDetailsOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Wide screens, where the details have a column of their own and cannot be closed (same query as in `styles/`). */
    wideLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Phones, where the details are in a bottom sheet (same query as in `styles/`). */
    phoneLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Gets the height of the bottom sheet's peek (`--sheet-peek`). */
    root: HTMLElement;
    onOpen: (area: SkiAreaOverview) => void;
    snow: SkiAreaSnow;
    weather: SkiAreaWeather;
    favourite: SkiAreaStar;
}

/**
 * The details of the ski area chosen in the list or on the map (FR-SEARCH-017) with a button to the 3D view: a column at
 * the left on wide screens, a modal side sheet from the left on others, and on phones a bottom sheet like the one of the 3D
 * view (`DomBottomSheet`).
 */
export class DomSkiAreaDetails {
    /** The side sheet; on wide screens CSS makes a column of it, without opening it. */
    private readonly dialog: ModalDialog;
    readonly sheetElement: HTMLElement;
    private readonly card: HTMLElement;
    private readonly sheet: DomBottomSheet;
    private units: UnitSystem;
    private area: SkiAreaOverview | undefined;
    private isHidden = true;
    /** Called when the user closes the details (set by the owner of the selection). */
    onClose: () => void = () => undefined;

    constructor(
        private readonly doc: Document,
        private readonly options: DomSkiAreaDetailsOptions
    ) {
        this.units = options.units;
        const create = (tag: string, className: string): HTMLElement => Object.assign(doc.createElement(tag), { className });
        this.dialog = new ModalDialog(doc, {
            id: 'ski-area-details',
            className: 'dialog-side-sheet from-left list-details',
            label: 'Ski area',
        });
        this.element.addEventListener('close', () => {
            // by the user: Escape or a click beside it; the event comes late, it may be open again
            if (this.isSheet && !this.element.open) this.onClose();
        });
        this.card = create('section', 'card ski-area-card');
        this.card.hidden = true;
        this.card.setAttribute('aria-label', 'Ski area');
        this.card.setAttribute(START_IN_PEEK, '');
        this.element.append(this.card);
        this.sheetElement = create('div', 'bottom-sheet');
        const grabber = create('div', 'sheet-grabber');
        grabber.setAttribute('aria-hidden', 'true');
        this.sheetElement.append(grabber, create('div', 'sheet-body'));

        const { phoneLayout, wideLayout, root } = options;
        this.sheet = new DomBottomSheet({ sheet: this.sheetElement, home: this.element, detailsCard: this.card, root }, () =>
            this.onClose()
        );
        this.sheet.setActive(phoneLayout.matches);
        phoneLayout.addEventListener('change', () => {
            this.sheet.setActive(phoneLayout.matches);
            this.updateDialog();
        });
        // with or without ×
        wideLayout.addEventListener('change', () => this.render());
    }

    show(area: SkiAreaOverview | undefined): void {
        this.area = area;
        // the card keeps its contents while it slides out
        if (!area) return this.render();
        this.options.snow.showSkiArea(area);
        this.options.weather.showSkiArea(area.id);
        this.options.favourite.showSkiArea(area);
        this.render();
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.options.snow.setUnits(units);
        this.options.weather.setUnits(units);
        this.render();
    }

    /** The right edge of the details, `undefined` while they are closed or in the bottom sheet. */
    get right(): number | undefined {
        // the side sheet may still be on its way
        if (this.isSheet) return this.element.offsetLeft + this.element.offsetWidth;
        return this.area && !this.options.phoneLayout.matches ? this.element.getBoundingClientRect().right : undefined;
    }

    /** Height of the screen the bottom sheet covers. */
    get coveredHeight(): number {
        return this.sheet.coveredHeight;
    }

    /** To be called when the details can be seen again, too: the bottom sheet has no height while it is hidden. */
    render(): void {
        const { area, card, doc } = this;
        this.isHidden = false;
        if (!area) {
            card.hidden = true;
            this.updateDialog();
            return;
        }
        const open = doc.createElement('a');
        open.className = 'details-open';
        // the bottom sheet can be dragged by it
        open.draggable = false;
        open.href = `?${new URLSearchParams({ [SKI_AREA_PARAM]: area.id }).toString()}`;
        const text = (className: string, content: string): HTMLElement =>
            Object.assign(doc.createElement('span'), { className, textContent: content });
        const symbol = text('details-open-icon', '');
        symbol.append(createIcon(doc, faCube));
        const label = text('details-open-label', '');
        label.append(
            text('details-open-title', 'View in 3D'),
            ' ',
            text('details-open-subtitle', 'Explore the terrain, lifts and runs in 3D')
        );
        open.append(symbol, label, createIcon(doc, faChevronRight));
        open.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            this.options.onOpen(area);
        });
        renderSkiAreaCard(card, area, {
            colors: this.options.colors,
            units: this.units,
            ...(!this.options.wideLayout.matches && { onClose: () => this.onClose() }),
            action: open,
            snow: this.options.snow.element,
            weather: this.options.weather.element,
            favourite: this.options.favourite.element,
        });
        card.hidden = false;
        this.updateDialog();
    }

    /** With the page: a dialog left open would block the next one. `render` brings the details back. */
    hide(): void {
        this.isHidden = true;
        this.updateDialog();
    }

    get element(): HTMLDialogElement {
        return this.dialog.element;
    }

    /** The details are a side sheet that shows. */
    private get isSheet(): boolean {
        const { wideLayout, phoneLayout } = this.options;
        return this.area !== undefined && !this.isHidden && !wideLayout.matches && !phoneLayout.matches;
    }

    private updateDialog(): void {
        if (this.isSheet === this.element.open) return;
        if (this.isSheet) {
            this.dialog.open();
            // not the first link, the website
            this.card.querySelector<HTMLElement>('.details-open')?.focus();
        } else this.dialog.close();
    }
}
