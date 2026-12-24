import { describe, expect, it } from 'vitest';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import { DIFFICULTY_ORDER, difficultyRank, runColor } from '@/domain/ski/ski-feature-style';
import type { RunColors } from '@/domain/style/rendering-style';

const UNKNOWN_RUN_COLOR = 0x8a8a8a;
const colors: RunColors = {
    difficulty: { green: 0x2e9e3e, blue: 0x1f6fd1, red: 0xd62828, black: 0x111111, orange: 0xf28c28 },
    uses: { nordic: 0x8e44ad, sled: 0x8b5a2b },
    unknown: UNKNOWN_RUN_COLOR,
};

const run = (uses: string[], difficulty?: string): SkiRun => ({
    kind: 'run',
    uses,
    ...(difficulty && { difficulty }),
    isArea: false,
    lines: [],
});

describe('runColor', () => {
    it('colours downhill runs by difficulty', () => {
        expect(runColor(run(['downhill'], 'novice'), colors)).toBe(0x2e9e3e);
        expect(runColor(run(['downhill'], 'easy'), colors)).toBe(0x1f6fd1);
        expect(runColor(run(['downhill'], 'intermediate'), colors)).toBe(0xd62828);
        expect(runColor(run(['downhill'], 'expert'), colors)).toBe(0x111111);
    });

    it('prefers downhill over other uses', () => {
        expect(runColor(run(['nordic', 'downhill'], 'easy'), colors)).toBe(0x1f6fd1);
    });

    it.each([
        ['europe', ['green', 'blue', 'red', 'black', 'black', 'orange', 'black']],
        ['north_america', ['green', 'green', 'blue', 'black', 'black', 'orange', 'black']],
        ['japan', ['green', 'green', 'red', 'black', 'black', 'orange', 'black']],
    ] as const)('follows the convention of the ski area: %s (FR-FEAT-003)', (convention, names) => {
        const actual = DIFFICULTY_ORDER.map((difficulty) => runColor(run(['downhill'], difficulty), colors, convention));

        expect(actual).toEqual(names.map((name) => colors.difficulty[name]));
    });

    it('colours other uses by their first known use', () => {
        expect(runColor(run(['hike', 'sled']), colors)).toBe(0x8b5a2b);
    });

    it('falls back to grey for unknown uses and downhill runs without difficulty', () => {
        expect(runColor(run(['hike']), colors)).toBe(UNKNOWN_RUN_COLOR);
        expect(runColor(run(['downhill']), colors)).toBe(UNKNOWN_RUN_COLOR);
    });
});

describe('difficultyRank', () => {
    const run = (difficulty?: string): SkiRun => ({
        kind: 'run',
        uses: ['downhill'],
        isArea: false,
        lines: [],
        ...(difficulty !== undefined && { difficulty }),
    });

    it('orders the easiest first and unknown difficulties last', () => {
        const ranks = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme', 'unknown-value', undefined].map(
            (difficulty) => difficultyRank(run(difficulty))
        );

        expect(ranks).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 7]);
    });
});
