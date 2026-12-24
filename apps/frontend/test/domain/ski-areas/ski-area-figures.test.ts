import { describe, expect, it } from 'vitest';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { GeoPoint } from '@/domain/shared/geo';
import { computeSkiAreaStatistics, isCompleteStatistics, skiAreaFigures } from '@/domain/ski-areas/ski-area-figures';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const colors = DEFAULT_RENDERING_STYLE.runs.colors;
const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());

describe('skiAreaFigures (FR-SEARCH-013)', () => {
    it('lists the run lengths from the easiest to the hardest without runs lacking a difficulty, and sums them', () => {
        const figures = skiAreaFigures({ runLengthKm: { other: 3, advanced: 2, easy: 5, novice: 0 } }, colors);

        expect(figures.runLengths.map((run) => [run.label, run.lengthKm])).toEqual([
            ['Easy', 5],
            ['Advanced', 2],
        ]);
        expect(figures.runLengths[0]!.color).toBe(colors.difficulty.blue);
        expect(figures.totalRunKm).toBe(7);
        expect(figures.minElevationM).toBeUndefined();
    });

    it('colours the run lengths in the convention of the ski area (FR-FEAT-003)', () => {
        const figures = skiAreaFigures({ runLengthKm: { easy: 5, intermediate: 2 } }, colors, undefined, 'north_america');

        expect(figures.runLengths.map((run) => run.color)).toEqual([colors.difficulty.green, colors.difficulty.blue]);
    });

    it('takes from the fallback only what the statistics lack', () => {
        const fallback = { runLengthKm: { expert: 7 }, estimatedRunLengthKm: {}, minElevationM: 900, maxElevationM: 1900 };

        const withLengths = skiAreaFigures({ runLengthKm: { easy: 1 } }, colors, fallback);
        const withoutAny = skiAreaFigures(undefined, colors, fallback);

        expect(withLengths.runLengths.map((run) => run.difficulty)).toEqual(['easy']);
        expect([withLengths.minElevationM, withLengths.maxElevationM]).toEqual([900, 1900]);
        expect(withoutAny.runLengths.map((run) => run.difficulty)).toEqual(['expert']);
    });

    it('adds the runs with an estimated difficulty to the statistics (Q11)', () => {
        const computed = { runLengthKm: { easy: 9, intermediate: 2, other: 1 }, estimatedRunLengthKm: { easy: 1, intermediate: 2 } };

        const figures = skiAreaFigures({ runLengthKm: { easy: 5, other: 3 } }, colors, computed);

        expect(figures.runLengths.map((run) => [run.difficulty, run.lengthKm])).toEqual([
            ['easy', 6],
            ['intermediate', 2],
        ]);
        expect(figures.totalRunKm).toBe(8);
    });

    it('knows complete statistics', () => {
        expect(isCompleteStatistics(undefined)).toBe(false);
        expect(isCompleteStatistics({ runLengthKm: { easy: 1 } })).toBe(false);
        expect(isCompleteStatistics({ runLengthKm: {}, minElevationM: 1, maxElevationM: 2 })).toBe(false);
        expect(isCompleteStatistics({ runLengthKm: { other: 4 }, minElevationM: 1, maxElevationM: 2 })).toBe(false);
        expect(isCompleteStatistics({ runLengthKm: { easy: 1 }, minElevationM: 1, maxElevationM: 2 })).toBe(true);
    });
});

describe('computeSkiAreaStatistics (FR-SEARCH-013)', () => {
    const line: GeoPoint[] = [
        { lon: 9.86, lat: 47.3 },
        { lon: 9.9, lat: 47.3 },
    ];
    const outside: GeoPoint[] = [
        { lon: 10.5, lat: 47.3 },
        { lon: 10.6, lat: 47.3 },
    ];

    it('sums downhill runs mapped as lines by difficulty and takes the elevation range of lifts and runs', () => {
        const features: SkiFeature[] = [
            { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], difficulty: 'advanced', difficultyEstimate: 'gradient', isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: true, lines: [line] },
            { kind: 'run', uses: ['nordic'], difficulty: 'easy', isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], difficulty: 'easy', tunnel: true, isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], difficulty: 'advanced', isArea: false, lines: [outside] },
            { kind: 'lift', liftType: 'chair_lift', lines: [line] },
        ];

        const statistics = computeSkiAreaStatistics(features, model);

        // about 3 km west to east (plus the climb of the ramp)
        expect(Object.keys(statistics.runLengthKm).sort()).toEqual(['advanced', 'easy', 'other']);
        expect(statistics.estimatedRunLengthKm).toEqual({ advanced: statistics.runLengthKm['advanced'] });
        expect(statistics.runLengthKm['easy']).toBeGreaterThan(3);
        expect(statistics.runLengthKm['easy']).toBeLessThan(3.2);
        expect(statistics.runLengthKm['other']).toBe(statistics.runLengthKm['easy']);
        expect(statistics.minElevationM).toBeLessThan(statistics.maxElevationM!);
    });

    it('leaves out lifts and runs of neighbouring ski areas (ADR-0035)', () => {
        const features: SkiFeature[] = [
            { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, neighbour: true, lines: [line] },
            { kind: 'lift', liftType: 'chair_lift', neighbour: true, lines: [line] },
        ];

        expect(computeSkiAreaStatistics(features, model)).toEqual({ runLengthKm: {}, estimatedRunLengthKm: {} });
    });

    it('has no elevation without lifts and runs on the terrain', () => {
        expect(computeSkiAreaStatistics([], model)).toEqual({ runLengthKm: {}, estimatedRunLengthKm: {} });
    });
});
