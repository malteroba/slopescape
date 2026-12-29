import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
import { DEFAULT_UNITS, type UnitSystem, formatDistance, formatGroupedElevation, snowAmount, snowUnit } from '@/domain/shared/units';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import {
    RUN_SHARE_PERCENT,
    SNOW_DAY_CM,
    type SnowReliability,
    type SnowSeason,
    type SnowStation,
    describeSnowDays,
    snowRatingName,
    snowflakesOf,
} from '@/domain/ski-areas/snow-reliability';
import { betaLabel } from './beta-tag';
import type { SkiAreaSnow } from './dom-ski-area-view';
import { createIcon } from './icons';
import { snowSeasonChart } from './snow-season-chart';
import { snowflakes } from './snowflakes';

export const NO_RATING = 'No data yet. There are too few snow measurements near this ski area for a rating.';
export const NO_SEASON = 'No measuring station nearby has enough past winters for a chart.';
export const NO_USUAL = 'Too few past winters to compare with';
export const SEASON_FAILED = 'The snow depths could not be loaded.';

export interface DomSnowReliabilityPanelOptions {
    units?: UnitSystem;
    loadSeason: (skiAreaId: string) => Promise<SnowSeason | undefined>;
}

type Season = { state: 'none' } | { state: 'loading' } | { state: 'failed' } | { state: 'ready'; value: SnowSeason | undefined };

/**
 * The snow reliability of a ski area as a section of its card (FR-SNOW-001 to 005): the rating in snowflakes with its reason and, on demand, the snow depth
 * through the season, or that there is no rating. The season is loaded when it is opened; it stays open for the next ski area.
 */
export class DomSnowReliabilityPanel implements SkiAreaSnow {
    readonly element: HTMLElement;
    private readonly heading: HTMLElement;
    private readonly rating: HTMLElement;
    private readonly toggle: HTMLButtonElement;
    private readonly details: HTMLElement;
    private area: Pick<SkiArea, 'id' | 'snowReliability'> | undefined;
    private season: Season = { state: 'none' };
    private units: UnitSystem;
    private isOpen = false;

    constructor(
        private readonly doc: Document,
        private readonly options: DomSnowReliabilityPanelOptions
    ) {
        this.units = options.units ?? DEFAULT_UNITS;
        this.heading = this.create('h3', '', betaLabel(doc, 'Snow reliability'), this.create('span', 'snow-kind', 'natural snow'));
        this.rating = this.create('div', '');
        this.toggle = this.create('button', 'text-button snow-season-toggle', 'Snow through the season') as HTMLButtonElement;
        this.toggle.type = 'button';
        this.toggle.append(createIcon(doc, faChevronDown));
        this.toggle.addEventListener('click', () => {
            this.isOpen = !this.isOpen;
            this.render();
            this.loadIfOpen();
        });
        this.details = this.create('div', 'snow-season-details');
        this.element = this.create('section', 'snow-reliability', this.heading, this.rating, this.toggle, this.details);
        this.render();
    }

    showSkiArea(area: Pick<SkiArea, 'id' | 'snowReliability'> | undefined): void {
        if (area?.id === this.area?.id) return;
        this.area = area;
        this.season = { state: 'none' };
        this.render();
        this.loadIfOpen();
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.render();
    }

    private loadIfOpen(): void {
        if (this.isOpen && this.area?.snowReliability && this.season.state === 'none') void this.load(this.area.id);
    }

    private async load(id: string): Promise<void> {
        this.season = { state: 'loading' };
        this.render();
        let season: Season;
        try {
            season = { state: 'ready', value: await this.options.loadSeason(id) };
        } catch (error) {
            console.warn(error);
            season = { state: 'failed' };
        }
        // another ski area is shown by now
        if (id !== this.area?.id) return;
        this.season = season;
        this.render();
    }

    private render(): void {
        const reliability = this.area?.snowReliability;
        this.element.hidden = this.area === undefined;
        this.rating.replaceChildren(...(reliability ? this.ratingOf(reliability) : [this.create('p', 'snow-unknown', NO_RATING)]));
        this.toggle.hidden = reliability === undefined;
        this.toggle.setAttribute('aria-expanded', String(this.isOpen));
        this.details.hidden = !this.isOpen || reliability === undefined;
        this.details.setAttribute('aria-busy', String(this.season.state === 'loading'));
        this.details.replaceChildren(...this.seasonContent());
    }

    private ratingOf(reliability: SnowReliability): HTMLElement[] {
        const count = snowflakesOf(reliability);
        const depth = `${snowAmount(SNOW_DAY_CM, this.units)} ${snowUnit(this.units)}`;
        return [
            this.create('div', 'snow-rating', snowflakes(this.doc, count), this.create('span', '', snowRatingName(count))),
            this.create(
                'p',
                '',
                `From December to March, at least ${RUN_SHARE_PERCENT} % of the runs have ${depth} of snow or more on `,
                this.create('strong', '', describeSnowDays(reliability)),
                '.'
            ),
        ];
    }

    private seasonContent(): HTMLElement[] {
        const { season } = this;
        if (season.state === 'none') return [];
        if (season.state === 'loading') return [this.create('div', 'snow-season-loading')];
        if (season.state === 'failed') {
            const retry = this.create('button', 'text-button', 'Try again') as HTMLButtonElement;
            retry.type = 'button';
            retry.addEventListener('click', () => {
                if (this.area) void this.load(this.area.id);
            });
            return [this.create('div', 'snow-season-failure', this.create('span', '', SEASON_FAILED), retry)];
        }
        if (!season.value) return [this.create('p', 'snow-note', NO_SEASON)];
        const { usual } = season.value;
        const past = usual
            ? this.create(
                  'p',
                  'snow-note',
                  `Usual: winters ${usual.firstWinter} to ${usual.lastWinter}`,
                  ...(usual.substitute ? [` from ${this.placeOf(usual.substitute)}`] : [])
              )
            : this.create('p', 'snow-note', NO_USUAL);
        const providers = new Map([season.value, usual?.substitute ?? season.value].map(({ provider }) => [provider.name, provider]));
        for (const { name, url } of providers.values()) {
            const link = this.create('a', '', name) as HTMLAnchorElement;
            Object.assign(link, { href: url, target: '_blank', rel: 'noopener noreferrer' });
            past.append(' · ', link);
        }
        // first, as it is the station of the snow depth on the card
        return [this.create('p', 'snow-note', this.placeOf(season.value)), snowSeasonChart(this.doc, season.value, this.units), past];
    }

    private placeOf({ station, elevationM, distanceKm }: SnowStation): string {
        return `${station} at ${formatGroupedElevation(elevationM, this.units)}, ${formatDistance(distanceKm, this.units)}`;
    }

    private create(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
        const element = this.doc.createElement(tag);
        if (className) element.className = className;
        element.append(...children);
        return element;
    }
}
