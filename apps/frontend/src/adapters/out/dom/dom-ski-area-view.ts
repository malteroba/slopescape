import type { SkiAreaView } from '@/application/ports/ski-area-view';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { ComputedSkiAreaStatistics } from '@/domain/ski-areas/ski-area-figures';
import type { RunColors } from '@/domain/style/rendering-style';
import { renderSkiAreaCard } from './ski-area-card';

export const APP_TITLE = 'SlopeScape';

export interface DomSkiAreaViewElements {
    /** The search field. */
    searchBox: { showSkiArea(area: SkiArea | undefined): void };
    /** Card with name, location, excerpt hint and key figures (FR-SEARCH-013). */
    card: HTMLElement;
    page: { title: string };
    colors: RunColors;
    weather: SkiAreaWeather;
}

/** The part of the card with the weather (`DomWeatherPanel`). */
export interface SkiAreaWeather {
    readonly element: HTMLElement;
    /** `undefined` for no ski area. */
    showSkiArea(id: string | undefined): void;
    setUnits(units: UnitSystem): void;
}

/**
 * Shows the ski area: its name as tab title (FR-SEARCH-010) and a card below the search field (`renderSkiAreaCard`,
 * FR-SEARCH-013). The card opens with every ski area and its × closes it until the next one. On phones it is the content
 * of the bottom sheet (`DomBottomSheet`), whose peek state shows its header.
 */
export class DomSkiAreaView implements SkiAreaView {
    private area: SkiArea | undefined;
    private computed: ComputedSkiAreaStatistics | undefined;

    constructor(
        private readonly elements: DomSkiAreaViewElements,
        private units: UnitSystem = DEFAULT_UNITS
    ) {
        elements.card.hidden = true;
    }

    showSkiArea(area: SkiArea | undefined): void {
        const { searchBox, card, page, weather } = this.elements;
        this.area = area;
        this.computed = undefined;
        page.title = area ? `${area.name} – ${APP_TITLE}` : APP_TITLE;
        searchBox.showSkiArea(area);
        weather.showSkiArea(area?.id);
        card.hidden = area === undefined;
        if (area) this.render(area, undefined);
        else card.replaceChildren();
    }

    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void {
        this.computed = statistics;
        if (this.area) this.render(this.area, statistics);
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.elements.weather.setUnits(units);
        if (this.area) this.render(this.area, this.computed);
    }

    private render(area: SkiArea, computed: ComputedSkiAreaStatistics | undefined): void {
        const { card, colors, weather } = this.elements;
        renderSkiAreaCard(card, area, {
            colors,
            units: this.units,
            computed,
            onClose: () => (card.hidden = true),
            weather: weather.element,
        });
    }
}
