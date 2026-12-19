import { type ElevationProfile, elevationAt, gradientAt } from '@/domain/elevation-profile';
import { formatElevation, formatLength } from '@/domain/units';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TITLE = 'Elevation profile';
/** Heights are drawn this much larger than lengths, the same for every run, so that steepness can be compared. */
const HEIGHT_SCALE = 2;
/** The height axis spans at least this share of the length: room above an almost flat run, to point at and label. */
const MIN_SPAN_SHARE = 0.1;
/** The lowest height gets a label only this far below that of the highest (share of the chart's height). */
const MIN_LABEL_GAP = 0.25;
/** Arrow keys move the reading by this share of the length. */
const KEY_STEP = 0.02;

/**
 * The elevation profile of a run as an area chart (FR-FEAT-021), from the top on the left to the bottom on the right.
 * Pointing at it, moving a finger across it or the arrow keys read height and gradient at a place, shown beside the title;
 * the place read by a finger stays marked after lifting it.
 */
export function elevationProfileChart(doc: Document, profile: ElevationProfile): HTMLElement {
    const { points, units } = profile;
    const lengthM = points.at(-1)!.distanceM;
    const heights = points.map((point) => point.elevationM);
    const topM = Math.max(...heights);
    const bottomM = Math.min(...heights);
    const spanM = Math.max(topM - bottomM, lengthM * MIN_SPAN_SHARE);
    // in percent of the plot, from its upper left corner
    const left = (distanceM: number): number => (distanceM / lengthM) * 100;
    const top = (elevationM: number): number => 100 - ((elevationM - bottomM) / spanM) * 100;

    const element = (className: string, text = ''): HTMLElement => {
        const div = doc.createElement('div');
        div.className = className;
        div.textContent = text;
        return div;
    };
    const root = element('elevation-profile');
    // width : height of the plot; the stylesheet makes a steep run narrower instead of changing the scale
    root.style.setProperty('--ratio', (lengthM / (spanM * HEIGHT_SCALE)).toFixed(3));
    const title = element('elevation-profile-title', TITLE);
    const reading = element('elevation-profile-reading');
    const header = element('elevation-profile-header');
    header.append(title, reading);

    const heightAxis = element('elevation-profile-heights');
    const heightLabel = (elevationM: number): void => {
        const label = element('elevation-profile-height', formatElevation(elevationM, units));
        label.style.top = `${top(elevationM)}%`;
        heightAxis.append(label);
    };
    heightLabel(topM);
    if (top(bottomM) - top(topM) >= MIN_LABEL_GAP * 100) heightLabel(bottomM);

    const line = points.map((p) => `${left(p.distanceM).toFixed(2)},${top(p.elevationM).toFixed(2)}`).join(' L');
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const [className, d] of [
        ['elevation-profile-area', `M0,100 L${line} L100,100 Z`],
        ['elevation-profile-line', `M${line}`],
    ] as const) {
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', className);
        path.setAttribute('d', d);
        svg.append(path);
    }
    const cursor = element('elevation-profile-cursor');
    const dot = element('elevation-profile-dot');
    const plot = element('elevation-profile-plot');
    plot.append(svg, cursor, dot);

    const distanceAxis = element('elevation-profile-distances');
    distanceAxis.append(element('', '0'), element('', formatLength(lengthM, units)));

    // a slider for assistive technology: its value is the place read
    plot.tabIndex = 0;
    plot.setAttribute('role', 'slider');
    plot.setAttribute('aria-label', TITLE);
    plot.setAttribute('aria-valuemin', '0');
    plot.setAttribute('aria-valuemax', String(Math.round(lengthM)));
    let share = 0;
    const heightThere = (): string => formatElevation(elevationAt(points, share * lengthM), units);
    const gradientThere = (): number => Math.round(gradientAt(points, share * lengthM) * 100);
    const read = (at: number): void => {
        share = Math.max(0, Math.min(1, at));
        const gradient = gradientThere();
        const arrow = gradient > 0 ? '↘ ' : gradient < 0 ? '↗ ' : '';
        reading.textContent = `${heightThere()} · ${arrow}${Math.abs(gradient)} %`;
        cursor.style.left = dot.style.left = `${share * 100}%`;
        dot.style.top = `${top(elevationAt(points, share * lengthM))}%`;
        root.classList.add('reading');
        announce();
    };
    const announce = (): void => {
        plot.setAttribute('aria-valuenow', String(Math.round(share * lengthM)));
        const gradient = gradientThere();
        const direction = gradient > 0 ? ' downhill' : gradient < 0 ? ' uphill' : '';
        plot.setAttribute(
            'aria-valuetext',
            `${heightThere()}, ${Math.abs(gradient)} %${direction}, at ${formatLength(share * lengthM, units)}`
        );
    };
    const clear = (): void => {
        root.classList.remove('reading');
        reading.textContent = '';
    };
    announce();

    let byTouch = false;
    const readPointer = (event: PointerEvent): void => {
        byTouch = event.pointerType === 'touch';
        const box = plot.getBoundingClientRect();
        if (box.width > 0) read((event.clientX - box.left) / box.width);
    };
    plot.addEventListener('pointerdown', readPointer);
    plot.addEventListener('pointermove', readPointer);
    // a lifted finger leaves too, but only then uncovers what it read
    const clearUnlessTouched = (): void => {
        if (!byTouch) clear();
    };
    plot.addEventListener('pointerleave', clearUnlessTouched);
    plot.addEventListener('blur', clearUnlessTouched);
    plot.addEventListener('keydown', (event) => {
        const target = {
            ArrowRight: share + KEY_STEP,
            ArrowUp: share + KEY_STEP,
            ArrowLeft: share - KEY_STEP,
            ArrowDown: share - KEY_STEP,
            Home: 0,
            End: 1,
        }[event.key];
        if (target === undefined) return;
        // neither scrolls the panel nor moves the map
        event.preventDefault();
        event.stopPropagation();
        byTouch = false;
        read(target);
    });

    root.append(header, heightAxis, plot, distanceAxis);
    return root;
}
