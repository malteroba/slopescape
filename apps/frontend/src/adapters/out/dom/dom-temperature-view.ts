import type { TemperatureLegend, TemperatureView } from '@/application/ports/temperature-view';
import { type UnitSystem, roundedElevation, temperatureUnit, temperatureValue } from '@/domain/shared/units';
import { weekday, zeroDegreeLevel } from '@/domain/ski-areas/weather';
import { MAX_CELSIUS, MIN_CELSIUS, TEMPERATURE_STEP, temperatureColor } from '@/domain/style/temperature';
import { FORECAST_FAILED } from './dom-weather-panel';

const NO_TEMPERATURES = 'No temperatures for this region.';
const LABELLED_CELSIUS = [-16, -8, 0, 8];

export interface TemperatureViewOptions {
    onDay: (date: string) => void;
    onRetry: () => void;
}

/** Legend of the temperatures on the terrain: the freezing level, the days to choose from and the colours (`temperature.css`). */
export class DomTemperatureView implements TemperatureView {
    constructor(
        private readonly element: HTMLElement,
        private readonly options: TemperatureViewOptions
    ) {
        element.setAttribute('role', 'group');
        element.setAttribute('aria-label', 'Air temperature');
    }

    hide(): void {
        this.element.hidden = true;
    }

    show(legend: TemperatureLegend): void {
        const { element } = this;
        // choosing a day renders the legend again: the focus stays on it
        const hadFocus = element.contains(element.ownerDocument.activeElement);
        element.hidden = false;
        element.setAttribute('aria-busy', String(legend.state === 'loading'));
        element.replaceChildren(...this.content(legend));
        if (hadFocus) element.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    }

    private content(legend: TemperatureLegend): HTMLElement[] {
        const heading = this.create('span', '', 'Air temperature');
        if (legend.state === 'loading') return [heading, this.create('p', '', 'Loading forecast…')];
        if (legend.state === 'empty') return [heading, this.create('p', '', NO_TEMPERATURES)];
        if (legend.state === 'failed') {
            const retry = this.button('text-button', 'Try again', this.options.onRetry);
            return [heading, this.create('p', '', FORECAST_FAILED), retry];
        }
        const { days, today, day, provider, units } = legend;
        const source = this.create('a', '', provider.name) as HTMLAnchorElement;
        source.href = provider.url;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        const title = this.create('div', 'temperature-title', heading);
        const zeroLevelM = zeroDegreeLevel(day.temperatures ?? []);
        if (zeroLevelM !== undefined) {
            const level = `${roundedElevation(zeroLevelM, units)} ${units === 'imperial' ? 'ft' : 'm'}`;
            title.append(this.create('strong', '', `${temperatureValue(0, units)} ${temperatureUnit(units)} at ${level}`));
        }
        const choice = this.create('div', 'temperature-days');
        for (const { date } of days) {
            const button = this.button('', date === today ? 'Today' : weekday(date), () => this.options.onDay(date));
            button.setAttribute('aria-pressed', String(date === day.date));
            choice.append(button);
        }
        return [title, choice, this.scale(units), this.create('p', '', 'Mean from 8:00 to 16:00, ', source)];
    }

    private scale(units: UnitSystem): HTMLElement {
        const colors = this.create('div', 'temperature-colors');
        for (let celsius = MIN_CELSIUS; celsius < MAX_CELSIUS; celsius += TEMPERATURE_STEP) {
            const [r, g, b] = temperatureColor(celsius + TEMPERATURE_STEP / 2).map((channel) => Math.round(channel * 255));
            const color = this.create('span', '');
            color.style.background = `rgb(${r}, ${g}, ${b})`;
            colors.append(color);
        }
        const labels = this.create('div', 'temperature-labels');
        for (const celsius of LABELLED_CELSIUS) {
            const label = this.create('span', celsius === 0 ? 'freezing' : '', temperatureValue(celsius, units));
            if (celsius === 0) label.append(` ${temperatureUnit(units)}`);
            label.style.setProperty('--at', String((celsius - MIN_CELSIUS) / (MAX_CELSIUS - MIN_CELSIUS)));
            labels.append(label);
        }
        return this.create('div', 'temperature-scale', colors, labels);
    }

    private button(className: string, text: string, onClick: () => void): HTMLButtonElement {
        const button = this.create('button', className, text) as HTMLButtonElement;
        button.type = 'button';
        button.addEventListener('click', onClick);
        return button;
    }

    private create(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
        const element = this.element.ownerDocument.createElement(tag);
        if (className) element.className = className;
        element.append(...children);
        return element;
    }
}
