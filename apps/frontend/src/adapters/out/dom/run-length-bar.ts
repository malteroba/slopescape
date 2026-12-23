import type { HexColor } from '@/domain/rendering-style';
import type { RunLengthFigure } from '@/domain/ski-area-figures';

/** The share of each difficulty as one bar (styles in `ski-area-card.css`); decorative, the figures are given as text. */
export function runLengthBar(doc: Document, runs: readonly RunLengthFigure[]): HTMLElement {
    const bar = doc.createElement('div');
    bar.className = 'run-length-bar';
    bar.setAttribute('aria-hidden', 'true');
    for (const run of runs) {
        const part = doc.createElement('span');
        // in metres: factors below 1 in total would not fill the bar
        part.style.flexGrow = String(run.lengthKm * 1000);
        part.style.background = cssColor(run.color);
        // black runs would vanish on dark surfaces
        if (isDark(run.color)) part.className = 'dark-run';
        bar.append(part);
    }
    return bar;
}

const isDark = (color: HexColor): boolean => [color >> 16, (color >> 8) & 0xff, color & 0xff].every((channel) => channel < 0x40);

export const cssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
