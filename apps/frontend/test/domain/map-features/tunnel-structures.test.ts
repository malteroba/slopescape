import { describe, expect, it } from 'vitest';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Building } from '@/domain/map-data/building';
import type { Road } from '@/domain/map-data/road';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import {
    buildRoadStructures,
    buildRunPortals,
    shortenRoadsToPortals,
    shortenRunsToPortals,
    withoutBuildingsInPortals,
} from '@/domain/map-features/tunnel-structures';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const GROUND_M = 1500;
const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const grid: ElevationGrid = {
    bbox,
    width: 3,
    height: 3,
    values: new Float32Array(9).fill(GROUND_M),
    minElevation: GROUND_M,
    maxElevation: GROUND_M,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = DEFAULT_RENDERING_STYLE.roads;
const at = (lon: number): GeoPoint => ({ lon, lat: 47.3 });
const road = (from: number, to: number, extra: Partial<Road> = {}): Road => ({
    id: `way/${from}`,
    roadClass: 'primary',
    line: [at(from), at(to)],
    ...extra,
});
/** On this level ground tunnels get openings. */
const vertices = (roads: Road[], tunnels: Road[]): number => buildRoadStructures(roads, tunnels, model, style).openings.positions.length;

const metre = 1 / 111_195;
const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
/** 400 × 400 m at 2 m around 9.86/47.3, with the height above `GROUND_M` at x (east) and z (south). */
function terrain(heightAt: (x: number, z: number) => number): TerrainModel {
    const count = 201;
    const values = Float32Array.from(
        { length: count * count },
        (_, i) => GROUND_M + heightAt((i % count) * 2 - 200, Math.floor(i / count) * 2 - 200)
    );
    const area = {
        minLon: 9.86 - 200 * lonMetre,
        minLat: 47.3 - 200 * metre,
        maxLon: 9.86 + 200 * lonMetre,
        maxLat: 47.3 + 200 * metre,
    };
    const [minElevation, maxElevation] = [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))];
    return buildTerrainModel({ bbox: area, width: count, height: count, values, minElevation, maxElevation }, new HypsometricPalette());
}
/** Level for x < 0, from there rising by 1 m per metre up to 60 m. */
const rising = (x: number): number => Math.min(Math.max(x, 0), 60);
/** Tunnel with a road on the surface at its western end only. */
const onePortal = vertices([road(9.85, 9.86)], [road(9.86, 9.88)]);

function drawnLength({ positions }: FeatureLayer): number {
    let sum = 0;
    for (let i = 0; i < positions.length; i += 6) {
        sum += Math.hypot(positions[i + 3]! - positions[i]!, positions[i + 5]! - positions[i + 2]!);
    }
    return sum;
}

/** Area of the faces pointing up, as drawn (back faces are culled). */
function areaFacingUp({ positions }: SolidMesh): number {
    let sum = 0;
    for (let i = 0; i < positions.length; i += 9) {
        const [ax, , az, bx, , bz, cx, , cz] = positions.subarray(i, i + 9) as unknown as number[];
        sum += Math.max((bz! - az!) * (cx! - ax!) - (bx! - ax!) * (cz! - az!), 0) / 2;
    }
    return sum;
}

describe('buildRoadStructures (FR-FEAT-022)', () => {
    it('marks each end that meets a road on the surface', () => {
        expect(onePortal).toBeGreaterThan(0);
        expect(vertices([road(9.85, 9.86), road(9.88, 9.89)], [road(9.86, 9.88)])).toBe(2 * onePortal);
        // e.g. cut off at the edge of the region
        expect(vertices([], [road(9.86, 9.88)])).toBe(0);
    });

    it('takes the pieces of a tunnel as one, whichever way they are drawn', () => {
        const surface = [road(9.85, 9.86), road(9.88, 9.89)];
        const pieces = [road(9.866, 9.872), road(9.866, 9.86), road(9.88, 9.872)];
        const joined = buildRoadStructures(surface, pieces, model, style);

        expect(joined.openings.positions.length).toBe(2 * onePortal);
        const whole = buildRoadStructures(surface, [road(9.86, 9.88)], model, style);
        expect(drawnLength(joined.lines)).toBeCloseTo(drawnLength(whole.lines), 0);
    });

    it('keeps two tunnels apart where a road on the surface lies between them', () => {
        const surface = [road(9.85, 9.86), road(9.87, 9.8701), road(9.88, 9.89)];
        expect(vertices(surface, [road(9.86, 9.87), road(9.8701, 9.88)])).toBe(4 * onePortal);
        expect(vertices(surface, [road(9.86, 9.87), road(9.87, 9.88)])).toBe(4 * onePortal);
    });

    it('draws a dashed line on the ground above the tunnel, hidden from afar', () => {
        const { lines } = buildRoadStructures([], [road(9.86, 9.88)], model, style);
        for (let i = 1; i < lines.positions.length; i += 3) expect(lines.positions[i]).toBeGreaterThan(GROUND_M + style.offset);
        const length = 0.02 * 111_195 * Math.cos((47.3 * Math.PI) / 180);
        expect(drawnLength(lines) / length).toBeCloseTo(0.5, 1);
        expect(lines.maxViewDistance).toBe(style.tunnelMaxViewDistance);
    });

    it('covers a gallery with a roof that is visible from above, without a dashed line', () => {
        const { solids, lines } = buildRoadStructures([road(9.86, 9.87, { gallery: true })], [], model, style);
        const length = 0.01 * 111_195 * Math.cos((47.3 * Math.PI) / 180);

        expect(areaFacingUp(solids) / length).toBeGreaterThan(style.widths.primary);
        expect(lines.positions).toHaveLength(0);
    });

    it('leaves out short tunnels and galleries', () => {
        const surface = [road(9.85, 9.86), road(9.8602, 9.87)];
        const { solids, lines } = buildRoadStructures(
            [...surface, road(9.88, 9.8802, { gallery: true })],
            [road(9.86, 9.8602)],
            model,
            style
        );
        expect(solids.positions).toHaveLength(0);
        expect(lines.positions).toHaveLength(0);
    });

    it('leaves out portals outside the terrain', () => {
        expect(vertices([road(9.82, 9.83)], [road(9.83, 9.85)])).toBe(0);
    });
});

describe('ends of road tunnels and galleries (FR-FEAT-022)', () => {
    const line = (x0: number, x1: number, z = 0): GeoPoint[] => [x0, x1].map((x) => ({ lon: 9.86 + x * lonMetre, lat: 47.3 - z * metre }));
    const roadOf = (points: GeoPoint[], extra: Partial<Road> = {}): Road => ({
        id: String(points[0]!.lon + points[0]!.lat),
        roadClass: 'secondary',
        line: points,
        ...extra,
    });
    /** Rising by `rise` metres per metre to the south. */
    const slope = (rise: number): TerrainModel => terrain((_, z) => (z + 200) * rise);
    const corners = (positions: Float32Array): { x: number; y: number; z: number }[] =>
        Array.from({ length: positions.length / 3 }, (_, i) => ({
            x: positions[3 * i]!,
            y: positions[3 * i + 1]!,
            z: positions[3 * i + 2]!,
        }));
    const { roads: style } = DEFAULT_RENDERING_STYLE;

    const hill = (): TerrainModel => terrain(rising);
    const intoHill = { approach: roadOf(line(-100, 0)), tunnel: roadOf(line(0, 150)) };

    it('puts a portal with ground around it where the terrain rises, less wide beside a road', () => {
        const model = hill();
        const built = (...others: Road[]): ReturnType<typeof buildRoadStructures> =>
            buildRoadStructures([intoHill.approach, ...others], [intoHill.tunnel], model, style);
        const southernReach = (ground: Float32Array): number => Math.max(...corners(ground).map(({ z }) => z));

        expect(built().solids.positions.length).toBeGreaterThan(0);
        expect(southernReach(built().ground)).toBeGreaterThan(10);
        expect(southernReach(built(roadOf(line(-100, 190, 14))).ground)).toBeLessThan(southernReach(built().ground) - 3);
    });

    it('puts a low ramp instead of a portal on level ground', () => {
        const { solids, openings, ground } = buildRoadStructures([intoHill.approach], [intoHill.tunnel], slope(0), style);

        expect(solids.positions).toHaveLength(0);
        expect(ground).toHaveLength(0);
        expect(Math.max(...corners(openings.positions).map(({ y }) => y))).toBeLessThan(GROUND_M + style.offset + 2);
        const xs = corners(openings.positions).map(({ x }) => x);
        expect(Math.min(...xs)).toBeCloseTo(-16, 0);
        expect(Math.max(...xs)).toBeLessThan(2);
    });

    it('puts no kerb into the openings of two tubes side by side', () => {
        const built = (z: number): number => {
            const roads = [roadOf(line(-100, 0)), roadOf(line(-100, 0, z))];
            const tunnels = [roadOf(line(0, 150)), roadOf(line(0, 150, z))];
            return buildRoadStructures(roads, tunnels, slope(0), style).openings.positions.length;
        };
        expect(built(8)).toBeLessThan(built(60));
    });

    it('gives two tubes side by side the same ends', () => {
        /** The slope starts 18 m farther in, or not at all, for the southern tube. */
        const built = (southern: (x: number) => number): ReturnType<typeof buildRoadStructures> => {
            const model = terrain((x, z) => (z < 12 ? rising(x) : southern(x)));
            const approaches = [intoHill.approach, approachAt(25)];
            return buildRoadStructures(approaches, [intoHill.tunnel, roadOf(line(0, 150, 25))], model, style);
        };
        const approachAt = (z: number): Road => roadOf(line(-100, 0, z));

        // two portals reach farther to the south than one
        const { solids } = built((x) => rising(x - 18));
        expect(Math.max(...corners(solids.positions).map(({ z }) => z))).toBeGreaterThan(25);
        expect(built(() => 0).solids.positions).toHaveLength(0);
        // alone, the southern one gets a ramp
        const alone = buildRoadStructures(
            [approachAt(25)],
            [roadOf(line(0, 150, 25))],
            terrain((x) => rising(x - 18)),
            style
        );
        expect(alone.solids.positions).toHaveLength(0);
    });

    it('puts a ramp where a road crosses before the terrain is high enough', () => {
        const crossing = roadOf([
            { lon: 9.86 + 10 * lonMetre, lat: 47.3 - 100 * metre },
            { lon: 9.86 + 10 * lonMetre, lat: 47.3 + 100 * metre },
        ]);
        const { solids, openings } = buildRoadStructures([intoHill.approach, crossing], [intoHill.tunnel], hill(), style);

        expect(solids.positions).toHaveLength(0);
        expect(openings.positions.length).toBeGreaterThan(0);
    });

    it('lets the roads that lead into a tunnel end a little under its dark opening', () => {
        const end = (model: TerrainModel): number => {
            const [road] = shortenRoadsToPortals([intoHill.approach], [intoHill.tunnel], model, style);
            return (road!.line.at(-1)!.lon - 9.86) / lonMetre;
        };

        // the front is at -3 m, the ramp starts at -16 m
        expect(end(hill())).toBeCloseTo(0, 0);
        expect(end(slope(0))).toBeCloseTo(-11, 0);
    });

    it('leaves out buildings in front of a tunnel', () => {
        const building = (x: number, z: number): Building => {
            const square = [line(x - 3, x + 3, z - 3), line(x - 3, x + 3, z + 3).toReversed()].flat();
            return { id: `${x},${z}`, category: 'other', shape: { type: 'footprint', ring: [...square, square[0]!] } };
        };
        const left = withoutBuildingsInPortals(
            [building(-5, 1), building(-30, 1), building(-5, 15), building(-50, 1)],
            [intoHill.approach],
            [intoHill.tunnel],
            hill(),
            style
        );

        expect(left.map(({ id }) => id)).toEqual(['-5,15', '-50,1']);
    });

    it('closes the gap between a gallery and the slope above it, but not over a road', () => {
        const model = slope(0.5);
        const gallery = roadOf(line(-50, 50), { gallery: true });
        const filled = corners(buildRoadStructures([gallery], [], model, style).ground);

        expect(filled.length).toBeGreaterThan(0);
        // the slope rises to the south
        expect(Math.min(...filled.map(({ z }) => z))).toBeGreaterThan(0);
        const farthest = filled.reduce((a, b) => (b.z > a.z ? b : a));
        expect(farthest.y).toBeLessThanOrEqual(terrainHeightAt(model, farthest.x, farthest.z));

        const between = roadOf(line(-100, 100, 9));
        expect(buildRoadStructures([gallery, between], [], model, style).ground).toHaveLength(0);
    });

    it('adds no ground to galleries on level ground', () => {
        const gallery = roadOf(line(-50, 50), { gallery: true });
        expect(buildRoadStructures([gallery], [], slope(0), style).ground).toHaveLength(0);
    });

    it('raises the roof of a gallery above the road on a steep slope', () => {
        const roofAboveRoad = (rise: number): number => {
            const model = slope(rise);
            const { solids } = buildRoadStructures([roadOf(line(-50, 50), { gallery: true })], [], model, style);
            return Math.max(...corners(solids.positions).map(({ y }) => y)) - terrainHeightAt(model, 0, 0);
        };

        expect(roofAboveRoad(0)).toBeCloseTo(6, 1);
        expect(roofAboveRoad(1.5)).toBeGreaterThan(1.5 * (style.widths.secondary / 2 + 1) + 1);
    });
});

describe('buildRunPortals (FR-FEAT-022)', () => {
    const run = (extra: Partial<SkiRun>): SkiRun => ({ kind: 'run', uses: ['downhill'], isArea: false, lines: [], ...extra });
    /** From x = 0 to the east. */
    const tunnel = run({ tunnel: true, lines: [[at(9.86), at(9.86 + 150 * lonMetre)]] });
    const axis = (positions: Float32Array, k: number): number[] => [...positions].filter((_, i) => i % 3 === k);
    const { runs: style } = DEFAULT_RENDERING_STYLE;

    it('puts round portals where the terrain rises', () => {
        const { solids } = buildRunPortals(
            [tunnel],
            terrain((x) => 2 * rising(x)),
            DEFAULT_RENDERING_STYLE
        );
        const [xs, ys, zs] = [0, 1, 2].map((k) => axis(solids.positions, k)) as [number[], number[], number[]];

        // an arch 2 m higher than a semicircle, with a wall on each side and a roof
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(style.tunnelWidth + 2 * 1.2, 1);
        expect(Math.max(...ys)).toBeCloseTo(GROUND_M + style.offset + style.tunnelWidth / 2 + 2 + 1.2, 1);
        expect(Math.min(...xs)).toBeCloseTo(-3, 1);
    });

    it('puts ramps on level ground, and nothing without a tunnel', () => {
        const level = terrain(() => 0);
        const { solids, openings, ground } = buildRunPortals([tunnel], level, DEFAULT_RENDERING_STYLE);

        expect(solids.positions).toHaveLength(0);
        expect(ground).toHaveLength(0);
        // one at each end
        expect(Math.min(...axis(openings.positions, 0))).toBeLessThan(0);
        expect(Math.max(...axis(openings.positions, 0))).toBeGreaterThan(150);
        expect(buildRunPortals([run({ lines: tunnel.lines })], level, DEFAULT_RENDERING_STYLE).openings.positions).toHaveLength(0);
    });

    /** Metres from the foot to the top of the front of a portal, and the height of its roof. */
    const portal = (heightAt: (x: number) => number): { lean: number; roof: number } => {
        const { positions } = buildRunPortals([tunnel], terrain(heightAt), DEFAULT_RENDERING_STYLE).solids;
        const [xs, ys] = [axis(positions, 0), axis(positions, 1)];
        const roof = Math.max(...ys);
        return { lean: Math.min(...xs.filter((_, i) => ys[i]! > roof - 0.01)) - Math.min(...xs), roof: roof - GROUND_M - style.offset };
    };

    it('stands upright on steep slopes, leans back on less steep ones and gives way to a ramp on flat ones', () => {
        expect(portal((x) => 1.5 * rising(x)).lean).toBeCloseTo(0, 1);
        expect(portal((x) => 0.5 * rising(x)).lean).toBeGreaterThan(3);
        expect(
            buildRunPortals(
                [tunnel],
                terrain((x) => 0.2 * rising(x)),
                DEFAULT_RENDERING_STYLE
            ).solids.positions
        ).toHaveLength(0);
    });

    it('is lower where the slope ends below its roof, and never higher than the terrain behind it', () => {
        const low = portal((x) => Math.min(2 * rising(x), 10.5));

        expect(low.roof).toBeLessThan(portal((x) => 2 * rising(x)).roof);
        expect(low.roof + style.offset).toBeLessThanOrEqual(10.5);
        expect(
            buildRunPortals(
                [tunnel],
                terrain((x) => Math.min(rising(x), 5)),
                DEFAULT_RENDERING_STYLE
            ).solids.positions
        ).toHaveLength(0);
    });

    it('covers the terrain in a leaning opening with the dark', () => {
        const model = terrain((x) => 0.5 * rising(x));
        const { positions } = buildRunPortals([tunnel], model, DEFAULT_RENDERING_STYLE).openings;
        const inPortal = axis(positions, 0).flatMap((x, i) => (x > 0 && x < 8 ? [i] : []));

        expect(inPortal.length).toBeGreaterThan(0);
        for (const i of inPortal) {
            expect(positions[3 * i + 1]!).toBeGreaterThan(terrainHeightAt(model, positions[3 * i]!, positions[3 * i + 2]!));
        }
    });

    it('starts the dark of a leaning opening where that leaves the ground, higher on the side where the ground is higher', () => {
        const model = terrain((x, z) => 0.5 * rising(x) + 0.2 * z);
        const { positions } = buildRunPortals([tunnel], model, DEFAULT_RENDERING_STYLE).openings;
        /** How far before the tunnel the dark begins between two distances to the side. */
        const start = (from: number, to: number): number =>
            Math.min(...axis(positions, 0).filter((_, i) => positions[3 * i + 2]! > from && positions[3 * i + 2]! < to));

        expect(start(6, 8)).toBeGreaterThan(start(-8, -6) + 0.5);
    });

    it('moves a portal forward to level ground', () => {
        // on a slope across the run from 8 m before the end of the tunnel
        const model = terrain((x, z) => (x <= -8 ? 0 : 50 - z / 2) + 3 * rising(x));
        const front = Math.min(...axis(buildRunPortals([tunnel], model, DEFAULT_RENDERING_STYLE).solids.positions, 0));

        expect(front).toBeLessThan(-7);
        expect(front).toBeGreaterThan(-13);
    });

    it('raises a portal on a slope across the opening, so that the ground does not cover it', () => {
        const model = terrain((x, z) => 200 - z + 3 * rising(x));
        const highest = terrainHeightAt(model, -3, -style.tunnelWidth / 2);
        const lowest = terrainHeightAt(model, -3, style.tunnelWidth / 2);
        const ys = axis(buildRunPortals([tunnel], model, DEFAULT_RENDERING_STYLE).solids.positions, 1);

        expect(Math.max(...ys) - 1.2 - style.offset - highest).toBeCloseTo((0.6 * style.tunnelWidth) / 2 + 2, 0);
        expect(Math.min(...ys)).toBeLessThan(lowest);
    });

    it('puts a mound over a portal that starts at its front and ends below the terrain', () => {
        const model = terrain(rising);
        const { ground } = buildRunPortals([tunnel], model, DEFAULT_RENDERING_STYLE);
        const [xs, ys, zs] = [0, 1, 2].map((k) => axis(ground, k)) as [number[], number[], number[]];
        const roof = GROUND_M + style.offset + style.tunnelWidth / 2 + 1.2;
        const above = xs.map((x, i) => ys[i]! - terrainHeightAt(model, x, zs[i]!));

        // covers the roof within a few metres, but nothing at the opening
        expect(Math.min(...xs)).toBeCloseTo(-2.5, 1);
        xs.forEach((x, i) => x < -2.4 && expect(above[i]).toBeLessThanOrEqual(0));
        expect(Math.max(...ys.filter((_, i) => xs[i]! < 2 && Math.abs(zs[i]!) < 1))).toBeGreaterThan(roof);
        // no edge in the air on either side or behind
        const outer = Math.max(...zs.map(Math.abs));
        zs.forEach((z, i) => Math.abs(z) > outer - 1 && expect(above[i]).toBeLessThanOrEqual(0));
        const end = Math.max(...xs);
        xs.forEach((x, i) => x > end - 1 && expect(above[i]).toBeLessThanOrEqual(0));
    });

    it('lets the runs that lead into a portal or ramp end a little under its dark opening', () => {
        const approach = run({ lines: [[at(9.86 - 100 * lonMetre), at(9.86)]] });
        const beside = run({ lines: [[at(9.86 - 100 * lonMetre), at(9.86 - 50 * lonMetre)]] });
        const ends = (model: TerrainModel): number[] =>
            shortenRunsToPortals([tunnel, approach, beside], model, DEFAULT_RENDERING_STYLE).map((feature) =>
                feature.kind === 'run' ? (feature.lines[0]!.at(-1)!.lon - 9.86) / lonMetre : NaN
            );

        const [tunnelEnd, approachEnd, besideEnd] = ends(terrain(rising));
        expect(tunnelEnd).toBeCloseTo(150, 0);
        expect(approachEnd).toBeCloseTo(0, 0);
        expect(besideEnd).toBeCloseTo(-50, 0);
        expect(ends(terrain(() => 0))[1]).toBeCloseTo(-11, 0);
    });

    it('puts a ramp where another run crosses before the terrain is high enough', () => {
        const lon = 9.86 + 18 * lonMetre;
        const crossing = run({
            lines: [
                [
                    { lat: 47.299, lon },
                    { lat: 47.301, lon },
                ],
            ],
        });
        const { solids, openings } = buildRunPortals([tunnel, crossing], terrain(rising), DEFAULT_RENDERING_STYLE);

        expect(solids.positions).toHaveLength(0);
        expect(openings.positions.length).toBeGreaterThan(0);
    });
});
