import { describe, expect, it } from 'vitest';
import { buildLifts, cableLines, clipToBounds, densify, pylonLines } from '@/domain/feature-layers';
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

describe('buildLifts', () => {
    const run: SkiFeature = { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [westToEast] };
    // `westToEast` starts outside the terrain
    const inside: GeoPoint[] = [
        { lon: 9.86, lat: 47.3 },
        { lon: 9.9, lat: 47.3 },
    ];
    const style = {
        ...DEFAULT_RENDERING_STYLE.lifts,
        cableHeight: 10,
        pylonMinHeight: 8,
        pylonMaxHeight: 30,
        pylonWidth: 1,
        cableSpacing: 4,
    };

    it('leaves runs to buildPistes', () => {
        const { lines, pylons } = buildLifts([run], model);

        expect(lines.positions).toHaveLength(0);
        expect(pylons.positions).toHaveLength(0);
    });

    it('spans aerial lifts as two parallel straight cables between the stations', () => {
        const { lines, pylons } = buildLifts([{ kind: 'lift', liftType: 'chair_lift', lines: [inside] }], model, style);
        const cable = points(lines.positions);
        const centerZ = (cable[0]!.z + cable[2]!.z) / 2;

        expect(cable).toHaveLength(4);
        // the lift runs west to east, so the cables lie north and south of it
        expect(Math.abs(cable[2]!.z - cable[0]!.z)).toBeCloseTo(4, 3);
        expect(cable[1]!.z).toBeCloseTo(cable[0]!.z, 3);
        for (const p of cable) expect(p.y).toBeCloseTo(terrainHeightAt(model, p.x, centerZ) + 10, 1);
        expect(pylons.positions).toHaveLength(0);
    });

    it('puts a mast with a crossbar carrying both cables at every inner node', () => {
        const line = [inside[0]!, { lon: 9.88, lat: 47.3 }, inside[1]!];
        const { lines, pylons } = buildLifts([{ kind: 'lift', liftType: 'chair_lift', lines: [line] }], model, style);
        const cableAtPylon = points(lines.positions)[1]!;
        const solid = points(pylons.positions);
        const top = Math.max(...solid.map((p) => p.y));
        const xs = solid.map((p) => p.x);
        const zs = solid.map((p) => p.z);
        const ground = terrainHeightAt(model, cableAtPylon.x, (Math.max(...zs) + Math.min(...zs)) / 2);

        // two boxes without a bottom: 10 triangles each
        expect(solid).toHaveLength(2 * 10 * 3);
        expect(top).toBeCloseTo(cableAtPylon.y, 3);
        expect(top - ground).toBeGreaterThanOrEqual(8 - 1e-3);
        expect(Math.min(...solid.map((p) => p.y))).toBeLessThan(ground);
        // the lift runs west to east, so the crossbar runs north to south, 10 % wider than the cables
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(4.4, 3);
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 3);
    });

    it('drapes surface lifts on the surface with an offset', () => {
        const { lines: lifts } = buildLifts([{ kind: 'lift', liftType: 't-bar', lines: [westToEast] }], model, {
            ...style,
            surfaceOffset: 2,
        });

        expect(lifts.positions.length).toBeGreaterThan(12);
        for (const p of points(lifts.positions)) expect(p.y).toBeCloseTo(terrainHeightAt(model, p.x, p.z) + 2, 1);
        expect(Array.from(lifts.colors.slice(0, 3))).toEqual([0x2b / 255, 0x2b / 255, 0x2b / 255].map(Math.fround));
    });

    it('draws surface lifts through tunnels as dashes on the surface (map convention)', () => {
        const build = (tunnel: boolean): { x: number; y: number; z: number }[] => {
            const lift: SkiFeature = { kind: 'lift', liftType: 'funicular', ...(tunnel && { tunnel: true }), lines: [westToEast] };
            return points(buildLifts([lift], model, { ...style, surfaceOffset: 2, tunnelDashM: 50 }).lines.positions);
        };
        const length = (line: { x: number; z: number }[]): number => {
            let sum = 0;
            for (let i = 0; i < line.length; i += 2) sum += Math.hypot(line[i + 1]!.x - line[i]!.x, line[i + 1]!.z - line[i]!.z);
            return sum;
        };
        const dashed = build(true);

        expect(length(dashed) / length(build(false))).toBeCloseTo(0.5, 1);
        for (const p of dashed) expect(p.y).toBeCloseTo(terrainHeightAt(model, p.x, p.z) + 2, 1);
    });

    it('keeps the cables of aerial lifts with a tunnel section', () => {
        const lift: SkiFeature = { kind: 'lift', liftType: 'gondola', lines: [westToEast] };

        expect(buildLifts([{ ...lift, tunnel: true }], model, style)).toEqual(buildLifts([lift], model, style));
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

        const { lines, pylons } = buildLifts([far], model);
        expect(lines.positions).toHaveLength(0);
        expect(pylons.positions).toHaveLength(0);
    });
});

describe('cableLines and pylonLines (FR-FEAT-008)', () => {
    // west to east with a bend, inside the terrain
    const path = [
        { x: -1000, z: 0 },
        { x: 0, z: 0 },
        { x: 1000, z: 500 },
    ];
    const tops = [1500, 1600, 1700];

    it('gives the two cables of the drawn lift, half the spacing to either side', () => {
        const [left, right] = cableLines(path, tops, 4, model);

        expect(left![0]).toEqual({ x: -1000, y: 1500, z: -2 });
        expect(right![0]).toEqual({ x: -1000, y: 1500, z: 2 });
        expect(left!.map((p) => p.y)).toEqual(tops);
    });

    it('outlines every pylon between the stations by its mast and crossbar', () => {
        const [mast, crossbar, ...rest] = pylonLines(path, tops, 4, model);

        expect(rest).toEqual([]);
        expect(mast).toEqual([
            { x: 0, y: terrainHeightAt(model, 0, 0), z: 0 },
            { x: 0, y: 1600, z: 0 },
        ]);
        // across the bisector of both spans, a little wider than the cables
        expect(crossbar!.every((p) => p.y === 1600)).toBe(true);
        expect(Math.hypot(crossbar![1]!.x - crossbar![0]!.x, crossbar![1]!.z - crossbar![0]!.z)).toBeGreaterThan(4);
    });
});
