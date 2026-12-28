import { type UnitSystem, snowAmount, snowUnit } from '@/domain/shared/units';
import { SEASON_DAYS, type SnowSeason, interpolatedDepth, seasonDate, seasonGaps, seasonMonths } from '@/domain/ski-areas/snow-reliability';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL = 'Snow depth through the season';
const CM_PER_INCH = 2.54;
/** Steps of the depth axis in the shown unit; the smallest that needs no more than `MAX_LINES` lines is taken. */
const AXIS_STEPS = [10, 20, 50, 100, 200];
const MAX_LINES = 4;
/** So many days without a value are bridged like measured ones, longer gaps with a dashed line. */
const SHORT_GAP_DAYS = 2;

/**
 * The snow depth from the start to the end of the season: the usual one with the range of most winters, and the current winter
 * until now, dashed where nothing was measured for longer. The usual one may be missing. Pointing at it, moving a finger across it or the arrow keys read a day, shown above the chart.
 */
export function snowSeasonChart(doc: Document, season: SnowSeason, units: UnitSystem): HTMLElement {
    const { startsOn, currentCm } = season;
    const usual = season.usual?.depths ?? [];
    const days = season.usual ? usual.length : SEASON_DAYS;
    const unitCm = units === 'imperial' ? CM_PER_INCH : 1;
    const maxCm = Math.max(...usual.map(({ highCm }) => highCm), ...currentCm.map((cm) => cm ?? 0), 10);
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

    const point = (day: number, cm: number): string => `${left(day).toFixed(2)},${top(cm).toFixed(2)}`;
    const upper = usual.map(({ highCm }, day) => point(day, highCm));
    const lower = usual.map(({ lowCm }, day) => point(day, lowCm)).reverse();
    const median = usual.map(({ medianCm }, day) => point(day, medianCm));
    const longGaps = seasonGaps(currentCm).filter(({ from, to }) => to - from - 1 > SHORT_GAP_DAYS);
    const gapEnds = new Set(longGaps.map(({ to }) => to));
    const first = currentCm.findIndex((cm) => cm !== undefined);
    // after a long gap a new line starts, at the point itself so that a single day shows as a dot
    const current = currentCm.flatMap((cm, day) =>
        cm === undefined ? [] : [`${day === first || gapEnds.has(day) ? `M${point(day, cm)} ` : ''}L${point(day, cm)}`]
    );
    const gaps = longGaps.map(({ from, to }) => `M${point(from, currentCm[from]!)} L${point(to, currentCm[to]!)}`);
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const [className, d] of [
        ...(season.usual
            ? ([
                  ['snow-season-range', `M${[...upper, ...lower].join(' L')} Z`],
                  ['snow-season-usual', `M${median.join(' L')}`],
              ] as const)
            : []),
        ['snow-season-gap', gaps.join(' ')],
        ['snow-season-current', current.join(' ')],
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
    // the newest value; some stations report a day later
    const latest = Math.max(
        0,
        currentCm.findLastIndex((cm) => cm !== undefined)
    );
    let day = latest;
    const read = (at: number): void => {
        day = Math.max(0, Math.min(days - 1, Math.round(at)));
        const date = seasonDate(startsOn, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const measured = currentCm[day];
        const depth = measured ?? interpolatedDepth(currentCm, day);
        const usualCm = usual[day]?.medianCm;
        const usually = usualCm === undefined ? undefined : `usually ${amount(usualCm)}`;
        const now = depth === undefined ? undefined : `${measured === undefined ? 'about ' : ''}${amount(depth)}`;
        const value = doc.createElement('strong');
        value.textContent = now ?? usually ?? 'no value';
        reading.replaceChildren(`${date}: `, value, ...(now && usually ? [`, ${usually}`] : []));
        cursor.style.left = dot.style.left = `${left(day)}%`;
        dot.style.top = `${top(depth ?? usualCm ?? 0)}%`;
        dot.hidden = depth === undefined && usualCm === undefined;
        dot.classList.toggle('usual', depth === undefined);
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
    // back to the newest value
    plot.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'mouse') return;
        root.classList.remove('reading');
        read(latest);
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
        ...(season.usual ? [['usual', 'Usual'] as const, ['range', '6 of 10 winters'] as const] : []),
    ] as const) {
        const entry = doc.createElement('span');
        entry.className = className;
        entry.textContent = text;
        legend.append(entry);
    }
    root.append(reading, depths, plot, months, legend);
    return root;
}
