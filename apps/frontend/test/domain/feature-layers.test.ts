import { describe, expect, it } from 'vitest';
import { buildFeatureLayers, clipToBounds, densify } from '@/domain/feature-layers';
import type { GeoPoint } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import type { SkiFeature } from '@/domain/ski-feature';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 0, z: 10 } };

const westToEast: GeoPoint[] = [
    { lon: 9.85, lat: 47.3 },
    { lon: 9.9, lat: 47.3 },
];

/** Splits a flat position array into points. */
function points(positions: Float32Array): { x: number; y: number; z: number }[] {
    const result = [];
    for (let i = 0; i < positions.length; i += 3) result.push({ x: positions[i]!, y: positions[i + 1]!, z: positions[i + 2]! });
    return result;
}

describe('densify', () => {
    it('inserts points so that no segment is longer than the spacing', () => {
        const xs = densify(
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            4
        ).map((p) => p.x);
        expect(xs).toHaveLength(4);
        [0, 10 / 3, 20 / 3, 10].forEach((x, i) => expect(xs[i]).toBeCloseTo(x));
    });
});

describe('clipToBounds', () => {
    it('keeps lines inside the bounds unchanged', () => {
        const line = [
            { x: 1, z: 1 },
            { x: 5, z: 5 },
            { x: 9, z: 1 },
        ];
        expect(clipToBounds(line, bounds)).toEqual([line]);
    });

    it('cuts segments at the border', () => {
        expect(
            clipToBounds(
                [
                    { x: -10, z: 5 },
                    { x: 5, z: 5 },
                ],
                bounds
            )
        ).toEqual([
            [
                { x: 0, z: 5 },
                { x: 5, z: 5 },
            ],
        ]);
    });

    it('splits a line that leaves and re-enters the bounds', () => {
        const pieces = clipToBounds(
            [
                { x: 2, z: 5 },
                { x: 5, z: 20 },
                { x: 8, z: 5 },
            ],
            bounds
        );
        expect(pieces).toHaveLength(2);
        expect(pieces[0]![1]!.z).toBeCloseTo(10);
        expect(pieces[1]![0]!.z).toBeCloseTo(10);
    });

    it('drops lines completely outside', () => {
        expect(
            clipToBounds(
                [
                    { x: 20, z: 20 },
                    { x: 30, z: 20 },
                ],
                bounds
            )
        ).toEqual([]);
    });
});

describe('buildFeatureLayers', () => {
    const run: SkiFeature = { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [westToEast] };

    it('returns a single lift layer and leaves runs to buildPistes', () => {
        const layers = buildFeatureLayers([run], model);

        expect(layers).toHaveLength(1);
        expect(layers[0]!.positions).toHaveLength(0);
    });

    it('spans aerial lifts as straight cables with a pylon at every node', () => {
        const lifts = buildFeatureLayers([{ kind: 'lift', liftType: 'chair_lift', lines: [westToEast] }], model, {
            ...DEFAULT_RENDERING_STYLE.lifts,
            cableHeight: 10,
        })[0]!;
        const [cableStart, cableEnd, ...pylons] = points(lifts.positions);

        expect(pylons).toHaveLength(4);
        expect(cableStart!.y).toBeCloseTo(terrainHeightAt(model, cableStart!.x, cableStart!.z) + 10, 1);
        expect(cableEnd!.y).toBeCloseTo(terrainHeightAt(model, cableEnd!.x, cableEnd!.z) + 10, 1);
        expect(pylons[0]!.y).toBeCloseTo(cableStart!.y - 10, 1);
    });

    it('drapes surface lifts on the surface with an offset', () => {
        const lifts = buildFeatureLayers([{ kind: 'lift', liftType: 't-bar', lines: [westToEast] }], model, {
            ...DEFAULT_RENDERING_STYLE.lifts,
            surfaceOffset: 2,
        })[0]!;

        expect(lifts.positions.length).toBeGreaterThan(12);
        for (const p of points(lifts.positions)) expect(p.y).toBeCloseTo(terrainHeightAt(model, p.x, p.z) + 2, 1);
        expect(Array.from(lifts.colors.slice(0, 3))).toEqual([0x2b / 255, 0x2b / 255, 0x2b / 255].map(Math.fround));
    });

    it('ignores features outside the terrain', () => {
        const far: SkiFeature = {
            kind: 'lift',
            lines: [
                [
                    { lon: 11, lat: 48 },
                    { lon: 11.1, lat: 48 },
                ],
            ],
        };

        expect(buildFeatureLayers([far], model).every((layer) => layer.positions.length === 0)).toBe(true);
    });
});
