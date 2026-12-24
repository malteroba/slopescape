import { faCircleInfo } from '@fortawesome/free-solid-svg-icons';
import { DEFAULT_UNITS, type UnitSystem, formatElevation, formatLength, snowAmount, snowUnit } from '@/domain/shared/units';
import {
    type ForecastDay,
    type SnowMeasurement,
    type WeatherForecast,
    type WeatherProvider,
    clock,
    describeTimes,
    skyOf,
    totalSnowfallCm,
} from '@/domain/ski-areas/weather';
import type { SkiAreaWeather } from './dom-ski-area-view';
import { createIcon } from './icons';
import { weatherIcon } from './weather-icons';
import { type WhenVisible, whenVisible } from './when-visible';

export const NO_STATION = 'No measuring station nearby.';
export const SNOW_DEPTH_FAILED = 'The snow depth could not be loaded.';
export const FORECAST_FAILED = 'The forecast could not be loaded.';

const FORECAST_DAYS = 7;
/** Days with less snow than this do not fill the chart. */
const MIN_CHART_CM = 10;

export interface DomWeatherPanelOptions {
    units?: UnitSystem;
    loadForecast: (skiAreaId: string) => Promise<WeatherForecast>;
    loadSnowDepth: (skiAreaId: string) => Promise<SnowMeasurement[]>;
    /** Replaced in tests. */
    whenVisible?: WhenVisible;
    now?: () => Date;
}

type Loaded<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'failed' };

const LOADING = { state: 'loading' } as const;

/**
 * Snow depth and forecast of a ski area as two sections (FR-WEATHER-001 to 003). It does not know where it is shown: it
 * loads a ski area's data once a part of it can be seen, e.g. when the bottom sheet is opened, the two independently.
 */
export class DomWeatherPanel implements SkiAreaWeather {
    readonly element: HTMLElement;
    private readonly depthSection: HTMLElement;
    private readonly forecastSection: HTMLElement;
    private depth: Loaded<SnowMeasurement[]> = LOADING;
    private forecast: Loaded<WeatherForecast> = LOADING;
    private units: UnitSystem;
    private skiAreaId: string | undefined;
    private stopWaiting: () => void = () => undefined;

    constructor(
        private readonly doc: Document,
        private readonly options: DomWeatherPanelOptions
    ) {
        this.units = options.units ?? DEFAULT_UNITS;
        this.depthSection = this.create('section', 'weather-section');
        this.forecastSection = this.create('section', 'weather-section');
        this.element = this.create('div', 'weather', this.depthSection, this.forecastSection);
        this.element.hidden = true;
    }

    showSkiArea(id: string | undefined): void {
        if (id === this.skiAreaId) return;
        this.skiAreaId = id;
        this.stopWaiting();
        this.element.hidden = id === undefined;
        this.depth = LOADING;
        this.forecast = LOADING;
        this.render();
        if (id === undefined) return;
        this.stopWaiting = (this.options.whenVisible ?? whenVisible)(this.element, () => {
            void this.loadDepth(id);
            void this.loadForecast(id);
        });
    }

    setUnits(units: UnitSystem): void {
        this.units = units;
        this.render();
    }

    private async loadDepth(id: string): Promise<void> {
        this.depth = LOADING;
        this.renderDepth();
        const depth = await load(this.options.loadSnowDepth(id));
        // another ski area is shown by now
        if (id !== this.skiAreaId) return;
        this.depth = depth;
        this.renderDepth();
    }

    private async loadForecast(id: string): Promise<void> {
        this.forecast = LOADING;
        this.renderForecast();
        const forecast = await load(this.options.loadForecast(id));
        if (id !== this.skiAreaId) return;
        this.forecast = forecast;
        this.renderForecast();
    }

    private render(): void {
        this.renderDepth();
        this.renderForecast();
    }

    private renderDepth(): void {
        const { depth, depthSection: section } = this;
        section.setAttribute('aria-busy', String(depth.state === 'loading'));
        const heading = this.create('h3', '', 'Snow depth');
        if (depth.state === 'loading') section.replaceChildren(heading, ...this.depthSkeleton());
        else if (depth.state === 'failed')
            section.replaceChildren(
                heading,
                this.failure(SNOW_DEPTH_FAILED, (id) => this.loadDepth(id))
            );
        else if (depth.value.length === 0) section.replaceChildren(heading, this.noStation());
        else section.replaceChildren(heading, ...this.measurements(depth.value));
    }

    private renderForecast(): void {
        const { forecast, forecastSection: section } = this;
        section.setAttribute('aria-busy', String(forecast.state === 'loading'));
        const heading = this.create('h3', '', 'Forecast');
        if (forecast.state === 'loading') section.replaceChildren(...this.forecastSkeleton(heading));
        else if (forecast.state === 'failed')
            section.replaceChildren(
                heading,
                this.failure(FORECAST_FAILED, (id) => this.loadForecast(id))
            );
        else section.replaceChildren(...this.forecastDays(heading, forecast.value));
    }

    private measurements(measurements: readonly SnowMeasurement[]): HTMLElement[] {
        const list = this.create('ul', 'snow-depths');
        for (const { station, elevationM, distanceKm, depthCm } of measurements) {
            list.append(
                this.create(
                    'li',
                    '',
                    this.create('span', 'snow-depth-value', this.amount(depthCm)),
                    this.create('span', '', `at ${this.elevation(elevationM)}`),
                    this.create('span', 'weather-note', `${station}, ${this.distance(distanceKm)}`)
                )
            );
        }
        const providers = new Map(measurements.map(({ provider }) => [provider.name, provider]));
        const times = describeTimes(
            measurements.map(({ measuredAt }) => measuredAt),
            this.options.now?.() ?? new Date()
        );
        const source = this.create('p', 'weather-note', `Measured ${times}`);
        for (const provider of providers.values()) source.append(' · ', this.link(provider));
        return [list, source];
    }

    private forecastDays(heading: HTMLElement, forecast: WeatherForecast): HTMLElement[] {
        const { elevationsM, days, updatedAt, provider } = forecast;
        const total = this.create('span', '', `${this.amount(totalSnowfallCm(forecast))} new snow`);
        const legend = this.create('p', 'weather-note snow-legend', `New snow in ${snowUnit(this.units)}`);
        legend.append(...elevationsM.map((elevation) => this.create('span', 'snow-legend-entry', this.elevation(elevation))));
        const chartCm = Math.max(MIN_CHART_CM, ...days.flatMap(({ snowfallCm }) => snowfallCm));
        const list = this.create('ul', 'forecast-days', ...days.map((day, i) => this.day(day, i === 0, elevationsM, chartCm)));
        const parts = [this.create('div', 'weather-heading', heading, total), legend, list];
        if (days.some(({ freezingLevelM }) => freezingLevelM !== undefined)) {
            const unit = this.units === 'imperial' ? 'feet' : 'metres';
            parts.push(this.create('p', 'weather-note freezing-level-note', `Bottom row: freezing level in ${unit}`));
        }
        return [...parts, this.create('p', 'weather-note', this.link(provider), `, updated ${clock(updatedAt)}`)];
    }

    private day(day: ForecastDay, isToday: boolean, elevationsM: readonly number[], chartCm: number): HTMLElement {
        const { date, snowfallCm, freezingLevelM } = day;
        const sky = skyOf(day);
        const bars = this.create('div', 'snow-bars');
        const hasSnow = snowfallCm.some((cm) => snowAmount(cm, this.units) !== '0');
        bars.setAttribute('role', 'img');
        bars.setAttribute(
            'aria-label',
            hasSnow ? snowfallCm.map((cm, i) => `${this.amount(cm)} at ${this.elevation(elevationsM[i]!)}`).join(', ') : 'No new snow'
        );
        if (hasSnow) bars.append(...snowfallCm.map((cm) => this.bar(cm, chartCm)));
        else bars.append(this.create('span', 'no-snow', '–'));
        return this.create(
            'li',
            '',
            this.create('span', 'forecast-day', isToday ? 'Today' : weekday(date)),
            sky ? weatherIcon(this.doc, sky) : this.create('span', 'weather-icon'),
            bars,
            this.create('span', 'freezing-level', freezingLevelM === undefined ? '' : this.freezingLevel(freezingLevelM))
        );
    }

    private bar(cm: number, chartCm: number): HTMLElement {
        const amount = snowAmount(cm, this.units);
        const bar = this.create('div', 'snow-bar', amount === '0' ? '' : amount);
        if (amount !== '0') {
            const fill = this.create('span', 'snow-bar-fill');
            fill.style.setProperty('--share', (cm / chartCm).toFixed(3));
            bar.append(fill);
        }
        return bar;
    }

    private failure(message: string, retry: (id: string) => Promise<void>): HTMLElement {
        const button = this.create('button', 'text-button', 'Try again') as HTMLButtonElement;
        button.type = 'button';
        button.addEventListener('click', () => {
            if (this.skiAreaId !== undefined) void retry(this.skiAreaId);
        });
        return this.create('div', 'weather-failure', this.create('span', '', message), button);
    }

    private noStation(): HTMLElement {
        return this.create('p', 'no-station', createIcon(this.doc, faCircleInfo), this.create('span', '', NO_STATION));
    }

    /** Placeholders as high as the later contents, so nothing jumps. */
    private depthSkeleton(): HTMLElement[] {
        const station = (): HTMLElement =>
            this.create(
                'li',
                '',
                this.skeleton('snow-depth-value', '4rem'),
                this.skeleton('', '5rem'),
                this.skeleton('weather-note', '7rem')
            );
        return [this.create('ul', 'snow-depths', station(), station()), this.skeleton('weather-note', '11rem', 'p')];
    }

    private forecastSkeleton(heading: HTMLElement): HTMLElement[] {
        const day = (): HTMLElement =>
            this.create(
                'li',
                '',
                this.skeleton('forecast-day', '1.5rem'),
                this.create('span', 'weather-icon weather-skeleton'),
                this.create('div', 'snow-bars', this.create('span', 'snow-bar-skeleton weather-skeleton')),
                this.skeleton('freezing-level', '1.8rem')
            );
        return [
            this.create('div', 'weather-heading', heading, this.skeleton('', '7rem')),
            this.skeleton('weather-note snow-legend', '13rem', 'p'),
            this.create('ul', 'forecast-days', ...Array.from({ length: FORECAST_DAYS }, day)),
            this.skeleton('weather-note freezing-level-note', '12rem', 'p'),
            this.skeleton('weather-note', '10rem', 'p'),
        ];
    }

    /** A line of text to come. */
    private skeleton(className: string, width: string, tag: 'span' | 'p' = 'span'): HTMLElement {
        const placeholder = this.create('span', 'weather-skeleton', '\u00a0');
        placeholder.style.width = width;
        return this.create(tag, className, placeholder);
    }

    private amount(cm: number): string {
        return `${snowAmount(cm, this.units)} ${snowUnit(this.units)}`;
    }

    private elevation(metres: number): string {
        return this.units === 'metric' ? `${Math.round(metres).toLocaleString('en-GB')} m` : formatElevation(metres, this.units);
    }

    private distance(km: number): string {
        return this.units === 'metric' ? `${Math.max(1, Math.round(km))} km` : formatLength(km * 1000, this.units);
    }

    private freezingLevel(metres: number): string {
        const value = this.units === 'imperial' ? metres / 0.3048 : metres;
        return (Math.round(value / 100) * 100).toLocaleString('en-GB');
    }

    private link({ name, url }: WeatherProvider): HTMLAnchorElement {
        const link = this.create('a', '', name) as HTMLAnchorElement;
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        return link;
    }

    private create(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
        const element = this.doc.createElement(tag);
        if (className) element.className = className;
        element.append(...children);
        return element;
    }
}

async function load<T>(value: Promise<T>): Promise<Loaded<T>> {
    try {
        return { state: 'ready', value: await value };
    } catch (error) {
        console.warn(error);
        return { state: 'failed' };
    }
}

/** `Fri`; the date is already local to the ski area. */
const weekday = (date: string): string => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
