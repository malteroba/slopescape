import { describe, expect, it } from 'vitest';
import { withoutRunsAlongLifts } from '@/domain/runs-along-lifts';
import { type Polyline, type SkiLift, type SkiRun, toPolyline } from '@/domain/ski-feature';

/** About 75 m east per 0.001° at this latitude, 111 m north. */
const line = (...points: [number, number][]): Polyline => toPolyline(points.map(([lon, lat]) => ({ lon, lat })));
const lift: SkiLift = { name: 'Bahn', lines: [line([13.55, 47.25], [13.56, 47.25])] };
const run = (overrides: Partial<SkiRun>): SkiRun => ({ uses: ['downhill'], isArea: false, lines: [], ...overrides });

describe('withoutRunsAlongLifts', () => {
    it('drops a run without difficulty that follows a lift', () => {
        // 5 m north of the lift
        const alongLift = run({ name: 'Tauernrunde', lines: [line([13.5505, 47.250045], [13.5595, 47.250045])] });

        expect(withoutRunsAlongLifts({ lifts: [lift], runs: [alongLift] }).runs).toEqual([]);
    });

    it('keeps runs with a difficulty, areas and runs that leave the lift', () => {
        const alongLift = [line([13.5505, 47.250045], [13.5595, 47.250045])];
        const runs = [
            run({ difficulty: 'easy', lines: alongLift }),
            run({ isArea: true, lines: alongLift }),
            // half of it 5 m from the lift, the other half 300 m away
            run({ lines: [line([13.5505, 47.250045], [13.555, 47.250045], [13.555, 47.2527], [13.5595, 47.2527])] }),
            run({ lines: [line([13.55, 47.26], [13.56, 47.26])] }),
        ];

        expect(withoutRunsAlongLifts({ lifts: [lift], runs }).runs).toEqual(runs);
    });

    it('keeps everything without lifts', () => {
        const features = { lifts: [], runs: [run({ lines: [line([13.55, 47.25], [13.56, 47.25])] })] };

        expect(withoutRunsAlongLifts(features)).toBe(features);
    });
});
