import { DEFAULT_RENDERING_STYLE, type DifficultyColor, type HexColor, type RunColors } from './rendering-style';
import type { RunConvention } from './ski-area';
import type { SkiRun } from './ski-feature';

export type { HexColor } from './rendering-style';

/** sRGB components in 0–1. */
export function hexToRgb(color: HexColor): [number, number, number] {
    return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}

const EUROPE: Readonly<Record<string, DifficultyColor>> = {
    novice: 'green',
    easy: 'blue',
    intermediate: 'red',
    advanced: 'black',
    expert: 'black',
    extreme: 'black',
    freeride: 'orange',
};

/** Colour of every OSM `piste:difficulty` on the signs of a convention; the colour values are in the rendering style. */
const DIFFICULTY_COLORS: Readonly<Record<RunConvention, Readonly<Record<string, DifficultyColor>>>> = {
    europe: EUROPE,
    north_america: { ...EUROPE, easy: 'green', intermediate: 'blue' },
    japan: { ...EUROPE, easy: 'green' },
};

/** Colour of a downhill run by its difficulty, in the convention of the ski area (FR-FEAT-003). */
export function difficultyColor(difficulty: string | undefined, colors: RunColors, convention: RunConvention = 'europe'): HexColor {
    const name = difficulty !== undefined ? DIFFICULTY_COLORS[convention][difficulty] : undefined;
    return name !== undefined ? colors.difficulty[name] : colors.unknown;
}

export function runColor(run: SkiRun, colors: RunColors = DEFAULT_RENDERING_STYLE.runs.colors, convention?: RunConvention): HexColor {
    if (run.uses.includes('downhill')) return difficultyColor(run.difficulty, colors, convention);
    for (const use of run.uses) {
        const color = colors.uses[use];
        if (color !== undefined) return color;
    }
    return colors.unknown;
}

/** OSM `piste:difficulty` values from the easiest to the hardest. */
export const DIFFICULTY_ORDER = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme'];

const DIFFICULTY_NAMES: Readonly<Record<string, string>> = {
    novice: 'Novice',
    easy: 'Easy',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
    expert: 'Expert',
    freeride: 'Freeride',
    extreme: 'Extreme',
};

/** Display name of an OSM `piste:difficulty`, e.g. `Intermediate`; unknown values capitalised. */
export function difficultyName(difficulty: string): string {
    return DIFFICULTY_NAMES[difficulty] ?? difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

/**
 * Rank of a run by its difficulty, the easiest first (blue before red before black); runs without a known
 * difficulty come last.
 */
export function difficultyRank(run: SkiRun): number {
    const rank = run.difficulty !== undefined ? DIFFICULTY_ORDER.indexOf(run.difficulty) : -1;
    return rank >= 0 ? rank : DIFFICULTY_ORDER.length;
}
