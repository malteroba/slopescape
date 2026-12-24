import { describe, expect, it } from 'vitest';
import type { SkiFeature, SkiRun } from '@/domain/map-data/ski-feature';
import type { BBox, GeoPoint } from '@/domain/shared/geo';
import { difficultyOfGradient, withEstimatedDifficulties } from '@/domain/ski/difficulty-estimate';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const bbox: BBox = { minLon: 9.85, minLat: 47.3, maxLon: 9.87, maxLat: 47.32 };
const METRES_PER_DEG_LAT = (6_371_008.8 * Math.PI) / 180;

/** A plane falling to the south by `gradient` (rise over run), with `exaggeration` applied to the heights. */
function slopeModel(gradient: number, exaggeration = 1): TerrainModel {
    const size = 41;
    const rowM = ((bbox.maxLat - bbox.minLat) * METRES_PER_DEG_LAT) / size;
    const values = Float32Array.from({ length: size * size }, (_, i) => 2000 - Math.floor(i / size) * rowM * gradient);
    const grid = { bbox, width: size, height: size, values, minElevation: values.at(-1)!, maxElevation: values[0]! };
    return buildTerrainModel(grid, new HypsometricPalette(), exaggeration);
}

/** Geographic point of local x/z metres around the model's origin (x east, z south). */
function geo(model: TerrainModel, x: number, z: number): GeoPoint {
    const metresPerDegLon = METRES_PER_DEG_LAT * Math.cos((model.origin.lat * Math.PI) / 180);
    return { lon: model.origin.lon + x / metresPerDegLon, lat: model.origin.lat - z / METRES_PER_DEG_LAT };
}

const run = (extra: Partial<SkiRun> = {}): SkiRun => ({ kind: 'run', uses: ['downhill'], isArea: false, lines: [], ...extra });

/** A line from (x0, z0) to (x1, z1) in local metres. */
const path = (model: TerrainModel, x0: number, z0: number, x1: number, z1: number): GeoPoint[] => [geo(model, x0, z0), geo(model, x1, z1)];

/** A rectangle as a closed ring. */
const box = (model: TerrainModel, x0: number, z0: number, x1: number, z1: number): GeoPoint[] =>
    [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
        [x0, z0],
    ].map(([x, z]) => geo(model, x!, z!));

const runs = (features: SkiFeature[]): SkiRun[] => features.filter((feature): feature is SkiRun => feature.kind === 'run');

describe('withEstimatedDifficulties (Q11)', () => {
    const flat = slopeModel(0.1);

    it('gives an area the difficulty of the centre line running through it', () => {
        const area = run({ isArea: true, lines: [box(flat, -50, -300, 50, 300)] });
        const centre = run({ difficulty: 'intermediate', lines: [path(flat, 0, -400, 0, 400)] });
        const beside = run({ difficulty: 'advanced', lines: [path(flat, 200, -400, 200, 400)] });

        const [estimated] = runs(withEstimatedDifficulties([area, centre, beside], flat));

        expect(estimated).toMatchObject({ difficulty: 'intermediate', difficultyEstimate: 'area' });
    });

    it('takes the difficulty with the longest part inside the area, but not a line only crossing it', () => {
        const area = run({ isArea: true, lines: [box(flat, -50, -300, 50, 300)] });
        const along = run({ difficulty: 'easy', lines: [path(flat, 0, -300, 0, 300)] });
        const shortPart = run({ difficulty: 'advanced', lines: [path(flat, -20, -300, -20, -200)] });
        const crossing = run({ isArea: true, lines: [box(flat, -50, -300, 50, 300)] });
        const across = run({ difficulty: 'advanced', lines: [path(flat, -500, 0, 500, 0)] });

        expect(runs(withEstimatedDifficulties([area, along, shortPart], flat))[0]).toMatchObject({ difficulty: 'easy' });
        // 100 m of the crossing line lie inside: enough to count, so the area is not left to the gradient
        expect(runs(withEstimatedDifficulties([crossing, across], flat))[0]).toMatchObject({ difficultyEstimate: 'area' });
        const sliver = run({ isArea: true, lines: [box(flat, -10, -300, 10, 300)] });
        // only 20 m inside: too little, so the gradient decides
        expect(runs(withEstimatedDifficulties([sliver, across], flat))[0]).toMatchObject({ difficultyEstimate: 'gradient' });
    });

    it('gives a line lying mostly inside an area the difficulty of the area', () => {
        const area = run({ isArea: true, difficulty: 'advanced', lines: [box(flat, -50, -300, 50, 300)] });
        const inside = run({ lines: [path(flat, 0, -280, 0, 280)] });
        const mostlyOutside = run({ lines: [path(flat, 0, 0, 0, 900)] });

        const [, a, b] = runs(withEstimatedDifficulties([area, inside, mostlyOutside], flat));

        expect(a).toMatchObject({ difficulty: 'advanced', difficultyEstimate: 'area' });
        expect(b).toMatchObject({ difficulty: 'easy', difficultyEstimate: 'gradient' });
    });

    it('gives a piece the difficulty of the other pieces of the same run', () => {
        const upper = run({ ref: '7', difficulty: 'intermediate', lines: [path(flat, 0, -300, 0, 0)] });
        const lower = run({ ref: '7', lines: [path(flat, 0, 0, 0, 300)] });

        expect(runs(withEstimatedDifficulties([upper, lower], flat))[1]).toMatchObject({
            difficulty: 'intermediate',
            difficultyEstimate: 'run',
        });
    });

    it('gives a link between runs of one difficulty that difficulty', () => {
        const left = run({ name: 'A', difficulty: 'advanced', lines: [path(flat, 0, -400, 0, 400)] });
        const right = run({ name: 'B', difficulty: 'advanced', lines: [path(flat, 300, -400, 300, 400)] });
        const link = run({ lines: [path(flat, 10, 0, 290, 100)] });
        const otherRight = run({ name: 'C', difficulty: 'easy', lines: [path(flat, 300, -400, 300, 400)] });
        const deadEnd = run({ lines: [path(flat, 10, 0, 150, 100)] });

        expect(runs(withEstimatedDifficulties([left, right, link], flat))[2]).toMatchObject({
            difficulty: 'advanced',
            difficultyEstimate: 'neighbours',
        });
        expect(runs(withEstimatedDifficulties([left, otherRight, link], flat))[2]).toMatchObject({ difficultyEstimate: 'gradient' });
        expect(runs(withEstimatedDifficulties([left, right, deadEnd], flat))[2]).toMatchObject({ difficultyEstimate: 'gradient' });
    });

    it('estimates the rest from the gradient along the line, on the true heights', () => {
        const fallLine = (model: TerrainModel): SkiRun => run({ lines: [path(model, 0, -300, 0, 300)] });
        const traverse = (model: TerrainModel): SkiRun => run({ lines: [path(model, -300, 0, 300, 0)] });
        const estimate = (model: TerrainModel, piste: SkiRun): string | undefined =>
            runs(withEstimatedDifficulties([piste], model))[0]!.difficulty;

        expect(estimate(slopeModel(0.2), fallLine(slopeModel(0.2)))).toBe('easy');
        expect(estimate(slopeModel(0.3), fallLine(slopeModel(0.3)))).toBe('intermediate');
        expect(estimate(slopeModel(0.5), fallLine(slopeModel(0.5)))).toBe('advanced');
        expect(estimate(slopeModel(0.3, 2), fallLine(slopeModel(0.3, 2)))).toBe('intermediate');
        // across a steep slope the way down is flat
        expect(estimate(slopeModel(0.5), traverse(slopeModel(0.5)))).toBe('easy');
    });

    it('measures areas in the fall line of the terrain, with higher limits', () => {
        const steep = slopeModel(0.42);
        const area = run({ isArea: true, lines: [box(steep, -300, -50, 300, 50)] });
        expect(runs(withEstimatedDifficulties([area], steep))[0]).toMatchObject({ difficulty: 'intermediate' });
    });

    it('keeps mapped difficulties, other uses, tunnels and lifts as they are', () => {
        const model = slopeModel(0.5);
        const features: SkiFeature[] = [
            { kind: 'lift', lines: [path(model, 0, -300, 0, 300)] },
            run({ difficulty: 'easy', lines: [path(model, 0, -300, 0, 300)] }),
            run({ uses: ['nordic'], lines: [path(model, 0, -300, 0, 300)] }),
            run({ tunnel: true, lines: [path(model, 500, -300, 500, 300)] }),
        ];

        expect(withEstimatedDifficulties(features, model)).toEqual(features);
    });
});

describe('difficultyOfGradient', () => {
    it('applies the limits inclusively', () => {
        const limits = { easy: 0.25, intermediate: 0.4 };
        expect(difficultyOfGradient(0.25, limits)).toBe('easy');
        expect(difficultyOfGradient(0.26, limits)).toBe('intermediate');
        expect(difficultyOfGradient(0.4, limits)).toBe('intermediate');
        expect(difficultyOfGradient(0.41, limits)).toBe('advanced');
    });
});
