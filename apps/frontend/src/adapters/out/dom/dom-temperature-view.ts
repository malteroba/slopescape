import type { ReadyTemperatureLegend, TemperatureDay, TemperatureLegend, TemperatureView } from '@/application/ports/temperature-view';
import { type UnitSystem, formatGroupedElevation, roundedElevation, temperatureUnit, temperatureValue } from '@/domain/shared/units';
import { celsiusAt, weekday, zeroDegreeLevel } from '@/domain/ski-areas/weather';
import { MAX_CELSIUS, MIN_CELSIUS, TEMPERATURE_STEP, temperatureColor } from '@/domain/style/temperature';
import { FORECAST_FAILED } from './dom-weather-panel';

const NO_TEMPERATURES = 'No temperatures for this region.';
/** Of the slider; the forecast is no more exact. */
const HEIGHT_STEP_M = 10;
const HEIGHT_COLORS = 60;
const LABELLED_CELSIUS = [-16, -8, 0, 8];

export interface TemperatureViewOptions {
    onDay: (date: string) => void;
    onRetry: () => void;
}

/**
 * Legend of the temperatures on the terrain (`temperature.css`): the days to choose from, on larger screens the freezing
 * level and the colours, on phones the colours of each day and a slider along the heights of the terrain that tells the temperature there.
 */
export class DomTemperatureView implements TemperatureView {
    /** Last chosen on the slider in this region; until then it shows no value. */
    private chosenM: number | undefined;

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
        element.dataset.state = legend.state;
        if (legend.state === 'loading') this.chosenM = undefined;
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
        const { days, today, day, units, minElevationM, maxElevationM } = legend;
        const title = this.create('div', 'temperature-title', heading);
        const zeroLevelM = zeroDegreeLevel(day.temperatures);
        if (zeroLevelM !== undefined) {
            const level = `${roundedElevation(zeroLevelM, units)} ${units === 'imperial' ? 'ft' : 'm'}`;
            title.append(this.create('strong', '', `${temperatureValue(0, units)} ${temperatureUnit(units)} at ${level}`));
        }
        const choice = this.create('div', 'temperature-days');
        for (const each of days) {
            const { date } = each;
            const button = this.button('', date === today ? 'Today' : weekday(date), () => this.options.onDay(date));
            button.setAttribute('aria-pressed', String(date === day.date));
            button.style.setProperty('--colors', heightColors(each, minElevationM, maxElevationM));
            choice.append(button);
        }
        return [title, choice, this.scale(units), this.create('p', '', 'Mean from 8:00 to 16:00'), this.heights(legend, zeroLevelM)];
    }

    /** The colours from the lowest to the highest point of the terrain as a slider, with the temperature at its height beside it. */
    private heights({ day, minElevationM, maxElevationM, units }: ReadyTemperatureLegend, zeroLevelM = minElevationM): HTMLElement {
        const [min, max] = [minElevationM, maxElevationM].map((height) => Math.round(height / HEIGHT_STEP_M) * HEIGHT_STEP_M) as [
            number,
            number,
        ];
        const at = (height: number): number => celsiusAt(day.temperatures, height);
        const slider = this.create('input', '') as HTMLInputElement;
        slider.type = 'range';
        slider.min = String(min);
        slider.max = String(max);
        slider.step = String(HEIGHT_STEP_M);
        slider.value = String(this.chosenM ?? zeroLevelM);
        slider.setAttribute('aria-label', 'Height');
        const bar = this.create('div', 'temperature-bar', slider);
        bar.style.setProperty('--colors', heightColors(day, min, max));
        const reading = this.create('div', 'temperature-reading');
        reading.ariaHidden = 'true';
        bar.append(reading);
        const read = (): void => {
            const height = Number(slider.value);
            bar.classList.toggle('chosen', this.chosenM !== undefined);
            const [elevation, temperature] = [
                formatGroupedElevation(height, units),
                `${temperatureValue(at(height), units)} ${temperatureUnit(units)}`,
            ];
            reading.replaceChildren(elevation, this.create('strong', '', temperature));
            slider.setAttribute('aria-valuetext', `${elevation}, ${temperature}`);
            bar.style.setProperty('--at', String((height - min) / (max - min || 1)));
        };
        const choose = (): void => {
            this.chosenM = Number(slider.value);
            read();
        };
        slider.addEventListener('input', choose);
        // Chrome does not follow a finger along a vertical slider
        const follow = ({ pointerId, clientY }: PointerEvent): void => {
            if (!slider.hasPointerCapture(pointerId)) return;
            const { top, height } = slider.getBoundingClientRect();
            slider.value = String(max - ((clientY - top) / height) * (max - min));
            choose();
        };
        slider.addEventListener('pointerdown', (event) => {
            slider.setPointerCapture(event.pointerId);
            follow(event);
        });
        slider.addEventListener('pointermove', follow);
        read();
        const end = (height: number): HTMLElement => this.create('span', '', `${temperatureValue(at(height), units)}°`);
        return this.create('div', 'temperature-heights', end(max), bar, end(min));
    }

    private scale(units: UnitSystem): HTMLElement {
        const colors = this.create('div', 'temperature-colors');
        for (let celsius = MIN_CELSIUS; celsius < MAX_CELSIUS; celsius += TEMPERATURE_STEP) {
            const color = this.create('span', '');
            color.style.background = cssColor(celsius + TEMPERATURE_STEP / 2);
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

/** The colours of a day from the lowest height at the bottom to the highest at the top. */
function heightColors({ temperatures }: TemperatureDay, min: number, max: number): string {
    const colors = Array.from({ length: HEIGHT_COLORS }, (_, i) =>
        cssColor(celsiusAt(temperatures, min + ((i + 0.5) / HEIGHT_COLORS) * (max - min)))
    );
    return `linear-gradient(to top, ${colors.join(', ')})`;
}

const cssColor = (celsius: number): string =>
    `rgb(${temperatureColor(celsius)
        .map((channel) => Math.round(channel * 255))
        .join(', ')})`;
