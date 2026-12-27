import { type UnitSystem, snowAmount, snowUnit } from '@/domain/shared/units';
import { type SnowSeason, seasonDate, seasonMonths } from '@/domain/ski-areas/snow-reliability';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL = 'Snow depth through the season';
const CM_PER_INCH = 2.54;
/** Steps of the depth axis in the shown unit; the smallest that needs no more than `MAX_LINES` lines is taken. */
const AXIS_STEPS = [10, 20, 50, 100, 200];
const MAX_LINES = 4;

/**
 * The snow depth from the start to the end of the season: the usual one with the range of most winters, and the current winter
 * until now. Pointing at it, moving a finger across it or the arrow keys read a day, shown above the chart.
 */
export function snowSeasonChart(doc: Document, season: SnowSeason, units: UnitSystem): HTMLElement {
    const { startsOn, usual, currentCm } = season;
    const days = usual.length;
    const unitCm = units === 'imperial' ? CM_PER_INCH : 1;
    const maxCm = Math.max(...usual.map(({ highCm }) => highCm), ...currentCm, 10);
    const step = (AXIS_STEPS.find((size) => size * unitCm * MAX_LINES >= maxCm) ?? AXIS_STEPS.at(-1)!) * unitCm;
    const topCm = maxCm * 1.08;
    // in percent of the plot, from its upper left corner
    const left = (day: number): number => (day / (days - 1)) * 100;
    const top = (cm: number): number => 100 - (cm / topCm) * 100;

    const element = (className: string, text = ''): HTMLElement => {
        const div = doc.createElement('div');
        div.className = className;
        div.textContent = text;
        return div;
    };
    const root = element('snow-season');
    const reading = element('snow-season-reading');
    const depths = element('snow-season-depths');
    const plot = element('snow-season-plot');
    for (let cm = 0; cm <= topCm; cm += step) {
        const label = element('', String(Math.round(cm / unitCm)));
        const line = element('snow-season-line');
        label.style.top = line.style.top = `${top(cm)}%`;
        depths.append(label);
        plot.append(line);
    }

    const path = (depthsCm: readonly number[]): string =>
        depthsCm.map((cm, day) => `${left(day).toFixed(2)},${top(cm).toFixed(2)}`).join(' L');
    const upper = path(usual.map(({ highCm }) => highCm));
    const lower = usual.map(({ lowCm }, day) => `${left(day).toFixed(2)},${top(lowCm).toFixed(2)}`).reverse();
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const [className, d] of [
        ['snow-season-range', `M${upper} L${lower.join(' L')} Z`],
        ['snow-season-usual', `M${path(usual.map(({ medianCm }) => medianCm))}`],
        ['snow-season-current', currentCm.length > 0 ? `M${path(currentCm)}` : ''],
    ] as const) {
        const shape = doc.createElementNS(SVG_NS, 'path');
        shape.setAttribute('class', className);
        shape.setAttribute('d', d);
        svg.append(shape);
    }
    const cursor = element('snow-season-cursor');
    const dot = element('snow-season-dot');
    plot.append(svg, cursor, dot);

    const months = element('snow-season-months');
    for (const { month, start, end } of seasonMonths(startsOn, days)) {
        // the last day alone would be a month too narrow for its name
        if (end - start < 0.05) continue;
        const label = element('', month.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }));
        label.style.flexGrow = String(end - start);
        months.append(label);
    }

    // a slider for assistive technology: its value is the day read
    plot.tabIndex = 0;
    plot.setAttribute('role', 'slider');
    plot.setAttribute('aria-label', LABEL);
    plot.setAttribute('aria-valuemin', '0');
    plot.setAttribute('aria-valuemax', String(days - 1));
    const amount = (cm: number): string => `${snowAmount(cm, units)} ${snowUnit(units)}`;
    const today = Math.min(currentCm.length, days) - 1;
    let day = Math.max(0, today);
    const read = (at: number): void => {
        day = Math.max(0, Math.min(days - 1, Math.round(at)));
        const date = seasonDate(startsOn, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const current = currentCm[day];
        const usually = `usually ${amount(usual[day]!.medianCm)}`;
        const value = doc.createElement('strong');
        value.textContent = current === undefined ? usually : amount(current);
        reading.replaceChildren(`${date}: `, value, ...(current === undefined ? [] : [`, ${usually}`]));
        cursor.style.left = dot.style.left = `${left(day)}%`;
        dot.style.top = `${top(current ?? usual[day]!.medianCm)}%`;
        dot.classList.toggle('usual', current === undefined);
        plot.setAttribute('aria-valuenow', String(day));
        plot.setAttribute('aria-valuetext', reading.textContent);
    };
    read(day);
    const readPointer = (event: PointerEvent): void => {
        const box = plot.getBoundingClientRect();
        if (box.width === 0) return;
        root.classList.add('reading');
        read(((event.clientX - box.left) / box.width) * (days - 1));
    };
    plot.addEventListener('pointerdown', readPointer);
    plot.addEventListener('pointermove', readPointer);
    // back to today
    plot.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'mouse') return;
        root.classList.remove('reading');
        read(today);
    });
    plot.addEventListener('keydown', (event) => {
        const target = {
            ArrowRight: day + 1,
            ArrowUp: day + 1,
            ArrowLeft: day - 1,
            ArrowDown: day - 1,
            PageUp: day + 30,
            PageDown: day - 30,
            Home: 0,
            End: days - 1,
        }[event.key];
        if (target === undefined) return;
        // neither scrolls the panel nor moves the map
        event.preventDefault();
        event.stopPropagation();
        root.classList.add('reading');
        read(target);
    });

    const legend = element('snow-season-legend');
    for (const [className, text] of [
        ['current', 'This winter'],
        ['usual', 'Usual'],
        ['range', '6 of 10 winters'],
    ] as const) {
        const entry = doc.createElement('span');
        entry.className = className;
        entry.textContent = text;
        legend.append(entry);
    }
    root.append(reading, depths, plot, months, legend);
    return root;
}
