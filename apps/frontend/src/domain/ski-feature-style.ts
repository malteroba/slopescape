import { DEFAULT_RENDERING_STYLE, type HexColor, type RunColors } from './rendering-style';
import type { SkiRun } from './ski-feature';

export type { HexColor } from './rendering-style';

/** sRGB components in 0–1. */
export function hexToRgb(color: HexColor): [number, number, number] {
    return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}

export function runColor(run: SkiRun, colors: RunColors = DEFAULT_RENDERING_STYLE.pistes.colors): HexColor {
    if (run.uses.includes('downhill'))
        return (run.difficulty !== undefined ? colors.difficulty[run.difficulty] : undefined) ?? colors.unknown;
    for (const use of run.uses) {
        const color = colors.uses[use];
        if (color !== undefined) return color;
    }
    return colors.unknown;
}
