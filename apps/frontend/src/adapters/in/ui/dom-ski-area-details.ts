import { faCube } from '@fortawesome/free-solid-svg-icons';
import { SKI_AREA_PARAM } from '@/adapters/in/url/url-region-selector';
import { DomBottomSheet, START_IN_PEEK } from '@/adapters/out/dom/dom-bottom-sheet';
import type { SkiAreaSnow, SkiAreaStar, SkiAreaWeather } from '@/adapters/out/dom/dom-ski-area-view';
import { createIcon } from '@/adapters/out/dom/icons';
import { renderSkiAreaCard } from '@/adapters/out/dom/ski-area-card';
import type { UnitSystem } from '@/domain/shared/units';
import type { SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import type { RunColors } from '@/domain/style/rendering-style';

export interface DomSkiAreaDetailsOptions {
    colors: RunColors;
    units: UnitSystem;
    /** Wide screens, where the details have a column of their own and cannot be closed (same query as in `styles/`). */
    wideLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Phones and tablets, where the details are in a bottom sheet (same query as in `styles/`). */
    compactLayout: Pick<MediaQueryList, 'matches' | 'addEventListener'>;
    /** Gets the height of the bottom sheet's peek (`--sheet-peek`). */
    root: HTMLElement;
    onOpen: (area: SkiAreaOverview) => void;
    snow: SkiAreaSnow;
    weather: SkiAreaWeather;
    favourite: SkiAreaStar;
}

/**
 * The details of the ski area chosen in the list or on the map (FR-SEARCH-017) with a button to the 3D view: a column at
 * the left on wide screens, a sheet at the left on others, and on phones and tablets a bottom sheet like the one of the 3D
 * view (`DomBottomSheet`).
 */
export class DomSkiAreaDetails {
    readonly element: HTMLElement;
    readonly sheetElement: HTMLElement;
    private readonly card: HTMLElement;
    private readonly sheet: DomBottomSheet;
    private units: UnitSystem;
    private area: SkiAreaOverview | undefined;
    /** Called when the user closes the details (set by the owner of the selection). */
    onClose: () => void = () => undefined;

    constructor(
        private readonly doc: Document,
        private readonly options: DomSkiAreaDetailsOptions
    ) {
        this.units = options.units;
        const create = (tag: string, className: string): HTMLElement => Object.assign(doc.createElement(tag), { className });
        this.element = create('div', 'list-details');
        this.card = create('section', 'card ski-area-card');
        this.card.hidden = true;
        this.card.setAttribute('aria-label', 'Ski area');
        this.card.setAttribute(START_IN_PEEK, '');
        this.element.append(this.card);
        this.sheetElement = create('div', 'bottom-sheet');
        const grabber = create('div', 'sheet-grabber');
        grabber.setAttribute('aria-hidden', 'true');
        this.sheetElement.append(grabber, create('div', 'sheet-body'));

        const { compactLayout, wideLayout, root } = options;
        this.sheet = new DomBottomSheet({ sheet: this.sheetElement, home: this.element, detailsCard: this.card, root }, () =>
            this.onClose()
        );
        this.sheet.setActive(compactLayout.matches);
        compactLayout.addEventListener('change', () => this.sheet.setActive(compactLayout.matches));
        // with or without ×
        wideLayout.addEventListener('change', () => this.render());
    }

    show(area: SkiAreaOverview | undefined): void {
        this.area = area;
        this.options.snow.showSkiArea(area);
        this.options.weather.showSkiArea(area?.id);
        this.options.favourite.showSkiArea(area);
        this.render();
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.options.snow.setUnits(units);
        this.options.weather.setUnits(units);
        this.render();
    }

    /** The right edge of the card, `undefined` while it is closed or in the bottom sheet. */
    get right(): number | undefined {
        return this.area && !this.options.compactLayout.matches ? this.card.getBoundingClientRect().right : undefined;
    }

    /** Height of the screen the bottom sheet covers. */
    get coveredHeight(): number {
        return this.sheet.coveredHeight;
    }

    /** To be called when the details can be seen again, too: the bottom sheet has no height while it is hidden. */
    render(): void {
        const { area, card, doc } = this;
        if (!area) {
            card.hidden = true;
            card.replaceChildren();
            return;
        }
        const open = doc.createElement('a');
        open.className = 'filled-button details-open';
        open.href = `?${new URLSearchParams({ [SKI_AREA_PARAM]: area.id }).toString()}`;
        open.append(createIcon(doc, faCube), 'Open in 3D');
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
    }
}
