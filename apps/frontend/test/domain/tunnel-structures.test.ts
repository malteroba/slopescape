import { describe, expect, it } from 'vitest';
import type { FeatureLayer } from '@/domain/feature-layers';
import type { ElevationGrid, GeoPoint } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import type { SolidMesh } from '@/domain/layer-geometry';
import { LocalProjection } from '@/domain/local-projection';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import type { Road } from '@/domain/road';
import type { SkiRun } from '@/domain/ski-feature';
import { type TerrainModel, buildTerrainModel, terrainHeightAt } from '@/domain/terrain-model';
import { buildRoadStructures, buildRunPortals } from '@/domain/tunnel-structures';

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
const vertices = (roads: Road[], tunnels: Road[]): number => buildRoadStructures(roads, tunnels, model, style).solids.positions.length;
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
    it('puts a portal at each end that meets a road on the surface', () => {
        expect(onePortal).toBeGreaterThan(0);
        expect(vertices([road(9.85, 9.86), road(9.88, 9.89)], [road(9.86, 9.88)])).toBe(2 * onePortal);
        // e.g. cut off at the edge of the region
        expect(vertices([], [road(9.86, 9.88)])).toBe(0);
    });

    it('takes the pieces of a tunnel as one, whichever way they are drawn', () => {
        const surface = [road(9.85, 9.86), road(9.88, 9.89)];
        const pieces = [road(9.866, 9.872), road(9.866, 9.86), road(9.88, 9.872)];
        const joined = buildRoadStructures(surface, pieces, model, style);

        expect(joined.solids.positions.length).toBe(2 * onePortal);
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

describe('added ground of roads (FR-FEAT-022)', () => {
    const metre = 1 / 111_195;
    const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
    const line = (x0: number, x1: number, z = 0): GeoPoint[] => [x0, x1].map((x) => ({ lon: 9.86 + x * lonMetre, lat: 47.3 - z * metre }));
    const roadOf = (points: GeoPoint[], extra: Partial<Road> = {}): Road => ({
        id: String(points[0]!.lon + points[0]!.lat),
        roadClass: 'secondary',
        line: points,
        ...extra,
    });
    /** 400 × 400 m at 2 m around the origin, rising by `rise` metres per metre to the south. */
    const slope = (rise: number): TerrainModel => {
        const count = 201;
        const span = 200;
        const values = Float32Array.from({ length: count * count }, (_, i) => GROUND_M + Math.floor(i / count) * 2 * rise);
        const small = {
            minLon: 9.86 - span * lonMetre,
            minLat: 47.3 - span * metre,
            maxLon: 9.86 + span * lonMetre,
            maxLat: 47.3 + span * metre,
        };
        return buildTerrainModel(
            { bbox: small, width: count, height: count, values, minElevation: GROUND_M, maxElevation: GROUND_M + 400 * rise },
            new HypsometricPalette()
        );
    };
    const corners = (positions: Float32Array): { x: number; y: number; z: number }[] =>
        Array.from({ length: positions.length / 3 }, (_, i) => ({
            x: positions[3 * i]!,
            y: positions[3 * i + 1]!,
            z: positions[3 * i + 2]!,
        }));
    const { roads: style } = DEFAULT_RENDERING_STYLE;

    it('surrounds the portals and falls more steeply beside a road', () => {
        const flat = slope(0);
        const approach = roadOf(line(-100, 0));
        const tunnel = roadOf(line(0, 150));
        const southernReach = (...others: Road[]): number => {
            const { ground } = buildRoadStructures([approach, ...others], [tunnel], flat, style);
            return Math.max(...corners(ground).map(({ z }) => z));
        };

        expect(southernReach()).toBeGreaterThan(20);
        expect(southernReach(roadOf(line(-100, 190, 14)))).toBeLessThan(southernReach() - 5);
    });

    it('draws the body of a tunnel at a height between its ends, with the dashed line on top', () => {
        // from north to south, uphill, on the surface
        const model = slope(0.2);
        const northSouth = (z0: number, z1: number): GeoPoint[] => [z0, z1].map((z) => ({ lon: 9.86, lat: 47.3 - z * metre }));
        const { ground, lines } = buildRoadStructures(
            [roadOf(northSouth(-150, -100)), roadOf(northSouth(100, 150))],
            [roadOf(northSouth(-100, 100))],
            model,
            style
        );
        const roofAt = (z: number): number =>
            Math.max(
                ...corners(ground)
                    .filter((p) => Math.abs(p.z - z) < 4)
                    .map(({ y }) => y)
            );

        expect(roofAt(50) - roofAt(-50)).toBeCloseTo(0.2 * 100, 0);
        expect(roofAt(0)).toBeGreaterThan(terrainHeightAt(model, 0, 0) + 6);
        const middle = corners(lines.positions).filter(({ z }) => Math.abs(z) < 20);
        expect(middle.length).toBeGreaterThan(0);
        for (const { y, z } of middle) expect(y).toBeGreaterThan(terrainHeightAt(model, 0, z) + 6);
    });

    it('leaves out the body of a tunnel below higher ground', () => {
        const count = 201;
        const values = Float32Array.from({ length: count * count }, (_, i) => {
            const x = (i % count) * 2 - 200;
            return GROUND_M + (Math.abs(x) < 60 ? 50 : 0);
        });
        const flat = slope(0);
        const ridge = buildTerrainModel(
            {
                bbox: {
                    minLon: 9.86 - 200 * lonMetre,
                    minLat: 47.3 - 200 * metre,
                    maxLon: 9.86 + 200 * lonMetre,
                    maxLat: 47.3 + 200 * metre,
                },
                width: count,
                height: count,
                values,
                minElevation: GROUND_M,
                maxElevation: GROUND_M + 50,
            },
            new HypsometricPalette()
        );
        const inTheMiddle = (model: TerrainModel): number => {
            const roads = [roadOf(line(-150, -100)), roadOf(line(100, 150))];
            const { ground } = buildRoadStructures(roads, [roadOf(line(-100, 100))], model, style);
            return corners(ground).filter(({ x }) => Math.abs(x) < 40).length;
        };

        expect(inTheMiddle(flat)).toBeGreaterThan(0);
        expect(inTheMiddle(ridge)).toBe(0);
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
    const buildPortals = (...args: Parameters<typeof buildRunPortals>): SolidMesh => buildRunPortals(...args).solids;

    it('moves a portal forward to level ground', () => {
        // 200 × 200 m at 2 m; level up to 8 m west of the tunnel's end, from there on a slope across the run
        const count = 101;
        const metre = 1 / 111_195;
        const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
        const small = {
            minLon: 9.86 - 100 * lonMetre,
            minLat: 47.3 - 100 * metre,
            maxLon: 9.86 + 100 * lonMetre,
            maxLat: 47.3 + 100 * metre,
        };
        const front = (levelUntilX: number): number => {
            const values = Float32Array.from({ length: count * count }, (_, i) => {
                const x = ((i % count) / (count - 1)) * 200 - 100;
                return x <= levelUntilX ? GROUND_M : GROUND_M + 100 - Math.floor(i / count);
            });
            const model = buildTerrainModel(
                { bbox: small, width: count, height: count, values, minElevation: GROUND_M, maxElevation: GROUND_M + 100 },
                new HypsometricPalette()
            );
            const tunnel = run({ tunnel: true, lines: [[at(9.86), at(9.86 + 80 * lonMetre)]] });
            const { positions } = buildPortals([tunnel], model, DEFAULT_RENDERING_STYLE);
            return Math.min(...positions.filter((_, i) => i % 3 === 0));
        };

        expect(front(100)).toBeCloseTo(-3, 1);
        expect(front(-8)).toBeLessThan(-7);
        expect(front(-8)).toBeGreaterThan(-13);
    });

    it('raises the portals on a slope across the opening, so that the ground does not cover it', () => {
        // rises steeply from south to north, across the run
        const slopeM = 0.105 * 111_195;
        const values = Float32Array.from({ length: 9 }, (_, i) => GROUND_M + slopeM * (1 - Math.floor(i / 3) / 2));
        const slope = buildTerrainModel(
            { ...grid, values, minElevation: GROUND_M, maxElevation: GROUND_M + slopeM },
            new HypsometricPalette()
        );
        const { tunnelWidth, tunnelHeight, offset } = DEFAULT_RENDERING_STYLE.runs;
        const { z } = new LocalProjection(slope.origin).toLocal(at(9.86), 0);
        const highest = terrainHeightAt(slope, 0, z - tunnelWidth / 2);
        const lowest = terrainHeightAt(slope, 0, z + tunnelWidth / 2);
        const { positions } = buildPortals([run({ tunnel: true })], slope, DEFAULT_RENDERING_STYLE);
        const ys = positions.filter((_, i) => i % 3 === 1);

        expect(Math.max(...ys) - 1.2 - offset - highest).toBeCloseTo(0.6 * tunnelHeight, 0);
        expect(Math.min(...ys)).toBeLessThan(lowest);
    });

    const run = (extra: Partial<SkiRun>): SkiRun => ({
        kind: 'run',
        uses: ['downhill'],
        isArea: false,
        lines: [[at(9.86), at(9.87)]],
        ...extra,
    });

    it('puts portals at both ends of runs through tunnels only', () => {
        const { positions } = buildPortals([run({ tunnel: true })], model, DEFAULT_RENDERING_STYLE);
        const { tunnelWidth, tunnelHeight, offset } = DEFAULT_RENDERING_STYLE.runs;
        const xs = positions.filter((_, i) => i % 3 === 0);
        const ys = positions.filter((_, i) => i % 3 === 1);
        const zs = positions.filter((_, i) => i % 3 === 2);

        expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(700);
        // the line runs from west to east; a wall on each side and a roof
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(tunnelWidth + 2 * 1.2, 1);
        expect(Math.max(...ys)).toBeCloseTo(GROUND_M + offset + tunnelHeight + 1.2, 1);
        expect(buildPortals([run({})], model, DEFAULT_RENDERING_STYLE).positions).toHaveLength(0);
    });

    describe('added ground', () => {
        const lonMetre = 1 / (111_195 * Math.cos((47.3 * Math.PI) / 180));
        const tunnel = run({ tunnel: true });
        const groundOf = (...runs: SkiRun[]): Float32Array => buildRunPortals(runs, model, DEFAULT_RENDERING_STYLE).ground;
        const axis = (ground: Float32Array, k: number): number[] => [...ground].filter((_, i) => i % 3 === k);
        const westEnd = new LocalProjection(model.origin).toLocal(at(9.86), 0).x;
        /** How far the added ground around the western portal reaches along the tunnel, metres from its end. */
        const alongWestPortal = (ground: Float32Array): number[] =>
            axis(ground, 0)
                .map((x) => x - westEnd)
                .filter((x) => x < 300);

        it('surrounds the portals up to their roof and leaves the front free', () => {
            const ground = groundOf(tunnel);
            const { tunnelHeight, offset } = DEFAULT_RENDERING_STYLE.runs;

            expect(Math.max(...axis(ground, 1))).toBeCloseTo(GROUND_M + offset + tunnelHeight + 1.5, 1);
            expect(Math.min(...axis(ground, 1))).toBeLessThan(GROUND_M);
            expect(Math.min(...alongWestPortal(ground))).toBeCloseTo(-2, 1);
        });

        it('leaves out the ground below a run that crosses above the tunnel', () => {
            const lon = 9.86 + 30 * lonMetre;
            const crossing = run({
                lines: [
                    [
                        { lat: 47.29, lon },
                        { lat: 47.31, lon },
                    ],
                ],
            });
            const { estimatedWidth } = DEFAULT_RENDERING_STYLE.runs;

            const isBelow = (x: number): boolean => Math.abs(x - 30) < estimatedWidth / 2;

            expect(alongWestPortal(groundOf(tunnel)).some(isBelow)).toBe(true);
            expect(alongWestPortal(groundOf(tunnel, crossing)).some(isBelow)).toBe(false);
            expect(alongWestPortal(groundOf(tunnel, crossing)).some((x) => x > 40)).toBe(true);
        });

        it('is not added without tunnels', () => {
            expect(groundOf(run({}))).toHaveLength(0);
        });
    });
});
