import { describe, expect, it } from 'vitest';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import type { Point2 } from '@/domain/shared/point';
import { groupRuns, runPieces } from '@/domain/ski/run-pieces';

const line = (...points: [number, number][]): Point2[] => points.map(([x, z]) => ({ x, z }));

const run = (extra: Partial<SkiRun> = {}): SkiRun => ({ kind: 'run', uses: ['downhill'], isArea: false, lines: [], ...extra });

describe('groupRuns (FR-FEAT-008)', () => {
    it('joins pieces with the same number across a gap, whatever their names and difficulties', () => {
        const runs = [
            run({ ref: '10c', name: 'Panorama', difficulty: 'easy' }),
            run({ ref: '10C', name: 'Panorma', difficulty: 'intermediate' }),
        ];
        const lines = [[line([0, 0], [500, 0])], [line([563, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1]]);
    });

    it('keeps pieces with the same number apart when they are far from each other', () => {
        const runs = [run({ ref: '1' }), run({ ref: '1' })];
        const lines = [[line([0, 0], [500, 0])], [line([700, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0], [1]]);
    });

    it('prefers the number to the name, so runs sharing a name stay apart', () => {
        const runs = [run({ ref: '10a', name: 'Panorama' }), run({ ref: '10b', name: 'Panorama' })];
        const lines = [[line([0, 0], [500, 0])], [line([500, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0], [1]]);
    });

    it('joins pieces by name when they have no number', () => {
        const runs = [run({ name: 'Streif', difficulty: 'expert' }), run({ name: 'streif', difficulty: 'easy' })];
        const lines = [[line([0, 0], [500, 0])], [line([600, 0], [900, 0])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1]]);
    });

    it('joins unnamed pieces only where they touch and have the same difficulty', () => {
        const runs = [
            run({ difficulty: 'easy' }),
            run({ difficulty: 'easy' }),
            run({ difficulty: 'easy' }),
            run({ difficulty: 'advanced' }),
        ];
        const lines = [[line([0, 0], [500, 0])], [line([520, 0], [900, 0])], [line([960, 0], [1200, 0])], [line([500, 10], [500, 400])]];

        expect(groupRuns(runs, lines)).toEqual([[0, 1], [2], [3]]);
    });
});

describe('runPieces (FR-FEAT-008)', () => {
    const upper = [line([0, 0], [500, 0])];
    const lower = [line([500, 0], [1000, 0])];
    const last = [line([1000, 0], [1500, 0])];

    it('counts a piece with several numbers to every one of these runs', () => {
        for (const ref of ['27;31', '27, 31', '27/31']) {
            const runs = [run({ ref: '27' }), run({ ref }), run({ ref: '31' })];

            expect(runPieces(runs, [upper, lower, last])).toEqual([
                { members: [0, 1], ref: '27' },
                { members: [1, 2], ref: '31' },
            ]);
        }
    });

    it('leaves tours in the list of numbers aside', () => {
        const runs = [run({ ref: 'The Challenge, Leogang-Runde, 212' }), run({ ref: '212' }), run({ ref: 'The Challenge, 215' })];

        expect(runPieces(runs, [upper, lower, last])).toEqual([
            { members: [0, 1], ref: '212' },
            { members: [2], ref: '215' },
        ]);
    });

    it('takes a piece with a tour only by its name, without a name with the tour as its number', () => {
        const runs = [run({ ref: 'The Challenge', name: 'Asitz' }), run({ name: 'Asitz' }), run({ ref: 'The Challenge' })];

        expect(runPieces(runs, [upper, lower, last])).toEqual([{ members: [0, 1] }, { members: [2], ref: 'The Challenge' }]);
    });

    it('takes numbers with letters and points as numbers', () => {
        const runs = [run({ ref: '6.0' }), run({ ref: 'W9' }), run({ ref: 'B' })];

        expect(runPieces(runs, [upper, lower, last]).map(({ ref }) => ref)).toEqual(['6.0', 'W9', 'B']);
    });

    it('counts a piece without number and name that leaves a run and comes back to it to that run', () => {
        const variant = [line([100, 0], [250, 200], [400, 10])];

        expect(runPieces([run({ difficulty: 'easy' }), run({ ref: '4' })], [variant, upper])).toEqual([{ members: [1, 0], ref: '4' }]);
    });

    it('keeps unnamed pieces apart that link two runs, only leave one, or are for another use', () => {
        const link = [line([100, 0], [100, 500])];
        const leaving = [line([300, 0], [300, -400])];
        const sled = [line([100, 0], [250, 200], [400, 10])];
        const runs = [
            run({ ref: '4' }),
            run({ ref: '5' }),
            run({ difficulty: 'easy' }),
            run({ difficulty: 'intermediate' }),
            run({ uses: ['sled'] }),
        ];

        expect(runPieces(runs, [upper, [line([0, 500], [500, 500])], link, leaving, sled])).toHaveLength(5);
    });
});
