import type { RunLengthFigure } from '@/domain/ski-areas/ski-area-figures';

/** The share of each difficulty as one bar (styles in `ski-area-card.css`); decorative, the figures are given as text. */
export function runLengthBar(doc: Document, runs: readonly RunLengthFigure[]): HTMLElement {
    const bar = doc.createElement('div');
    bar.className = 'run-length-bar';
    bar.setAttribute('aria-hidden', 'true');
    for (const run of runs) {
        const part = doc.createElement('span');
        // in metres: factors below 1 in total would not fill the bar
        part.style.flexGrow = String(run.lengthKm * 1000);
        part.style.setProperty('--run-color', cssColor(run.color));
        bar.append(part);
    }
    return bar;
}

export const cssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
