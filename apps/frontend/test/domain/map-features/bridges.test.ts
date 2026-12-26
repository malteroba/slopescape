import { describe, expect, it } from 'vitest';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Road } from '@/domain/map-data/road';
import { type Bridge, buildBridges, layBridges } from '@/domain/map-features/bridges';
import { buildRoads } from '@/domain/map-features/road-surfaces';
import type { GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const GROUND_M = 1500;
/** The smallest height is fixed here, so the tests do not depend on the one set in `rendering-style.json`. */
const style = { ...DEFAULT_RENDERING_STYLE.roads, minBridgeHeight: 3 };
const metre = 1 / 111_195;
const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
/** Metres east and south of 9.86/47.3. */
const at = (x: number, z = 0): GeoPoint => ({ lon: 9.86 + x * lonMetre, lat: 47.3 - z * metre });

/** 400 × 400 m at 2 m around 9.86/47.3, with the height above `GROUND_M` at x (east) and z (south). */
function terrain(heightAt: (x: number, z: number) => number): TerrainModel {
    const count = 201;
    const values = Float32Array.from(
        { length: count * count },
        (_, i) => GROUND_M + heightAt((i % count) * 2 - 200, Math.floor(i / count) * 2 - 200)
    );
    const [southWest, northEast] = [at(-200, 200), at(200, -200)];
    const bbox = { minLon: southWest.lon, minLat: southWest.lat, maxLon: northEast.lon, maxLat: northEast.lat };
    const [minElevation, maxElevation] = [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))];
    return buildTerrainModel({ bbox, width: count, height: count, values, minElevation, maxElevation }, new HypsometricPalette());
}
/** A valley running north to south, `depth` deep at x = 0 and level beyond 50 m. */
const valley = (depth: number) => (x: number) => -depth * Math.max(1 - Math.abs(x) / 50, 0);

const road = (id: string, line: GeoPoint[], extra: Partial<Road> = {}): Road => ({ id, roadClass: 'primary', line, ...extra });
const west = road('way/1', [at(-150), at(-60)]);
const bridge = road('way/2', [at(-60), at(60)], { bridge: true });
const east = road('way/3', [at(60), at(150)]);

const lay = (roads: Road[], model: TerrainModel): { bridges: Bridge[]; roads: Road[] } => layBridges(roads, model, style);
const heights = ({ points }: Bridge): number[] => points.map((p) => p.y - GROUND_M - style.offset);
const lowest = ({ positions }: SolidMesh): number => positions.reduce((min, y, i) => (i % 3 === 1 ? Math.min(min, y) : min), Infinity);

describe('layBridges (FR-FEAT-024)', () => {
    it('leads a bridge straight over a valley, from the terrain at one end to that at the other', () => {
        const { bridges } = lay([west, bridge, east], terrain(valley(20)));

        expect(bridges).toHaveLength(1);
        expect(bridges[0]!.width).toBe(style.widths.primary);
        for (const height of heights(bridges[0]!)) expect(height).toBeCloseTo(0, 1);
    });

    it('leaves roads on the terrain where the bridge hardly rises above it', () => {
        const { bridges, roads } = lay([west, bridge, east], terrain(valley(2)));

        expect(bridges).toEqual([]);
        expect(roads.some((r) => r.bridge)).toBe(false);
        expect(roads).toHaveLength(3);
    });

    it('takes a bridge mapped in pieces as one', () => {
        const pieces = [road('way/2', [at(-60), at(0)], { bridge: true }), road('way/4', [at(60), at(0)], { bridge: true })];
        const { bridges, roads } = lay([west, ...pieces, east], terrain(valley(20)));

        expect(bridges).toHaveLength(1);
        for (const height of heights(bridges[0]!)) expect(height).toBeCloseTo(0, 1);
        expect(roads.filter((r) => r.bridge).map((r) => r.id)).toEqual(['way/2', 'way/4']);
    });

    it('rises over ground higher than the line between its ends, also beside the middle of the road', () => {
        const hillBeside = (x: number, z: number): number => (z > 3 && Math.abs(x) < 10 ? 5 : valley(20)(x));
        const [found] = lay([west, bridge, east], terrain(hillBeside)).bridges;

        expect(Math.max(...heights(found!))).toBeGreaterThan(4.5);
        expect(heights(found!)[0]).toBeCloseTo(0, 1);
    });

    it('is tilted like the terrain at its ends and level in the middle', () => {
        const slope = (x: number, z: number): number => valley(20)(x) + z * 0.4;
        const { tilts } = lay([west, bridge, east], terrain(slope)).bridges[0]!;

        expect(tilts[0]).toBeCloseTo(0.4, 1);
        expect(tilts.at(-1)).toBeCloseTo(0.4, 1);
        expect(tilts[Math.floor(tilts.length / 2)]).toBeCloseTo(0, 5);
    });

    it('goes on level where the edge of the region cuts it', () => {
        const falling = (x: number): number => -Math.max(x - 60, 0) * 0.2;
        const [found] = lay([west, road('way/2', [at(60), at(400)], { bridge: true })], terrain(falling)).bridges;

        for (const height of heights(found!)) expect(height).toBeCloseTo(0, 0);
    });

    it('ends a ramp at the height of the bridge it leaves', () => {
        const main = road('way/2', [at(-60), at(0), at(60)], { bridge: true });
        const ramp = road('way/5', [at(0), at(0, 40)], { bridge: true, roadClass: 'tertiary' });
        const { bridges } = lay([west, main, ramp, east], terrain(valley(20)));

        expect(bridges).toHaveLength(2);
        expect(heights(bridges[1]!)[0]).toBeCloseTo(0, 1);
    });
});

describe('buildBridges (FR-FEAT-024)', () => {
    const build = (roads: Road[], model: TerrainModel): ReturnType<typeof buildBridges> => {
        const laid = lay(roads, model);
        return buildBridges(laid.bridges, laid.roads, model, style);
    };

    it('draws nothing without bridges', () => {
        const { deck, solid } = build([west], terrain(valley(20)));

        expect(deck.indices).toHaveLength(0);
        expect(solid.positions).toHaveLength(0);
    });

    it('stands on piers that reach into the ground', () => {
        const { deck, solid } = build([west, bridge, east], terrain(valley(20)));

        expect(deck.indices.length).toBeGreaterThan(0);
        expect(lowest(solid)).toBeLessThan(GROUND_M - 12);
    });

    it('has no piers over low ground or on a road below', () => {
        const slabBottom = GROUND_M - 1.5;
        const roadsBelow = [-20, 20].map((x) => road(`way/${x}`, [at(x, -100), at(x, 100)]));

        expect(lowest(build([west, bridge, east], terrain(valley(5))).solid)).toBeGreaterThan(slabBottom);
        expect(lowest(build([west, bridge, east, ...roadsBelow], terrain(valley(20))).solid)).toBeGreaterThan(slabBottom);
    });

    it('replaces the road on the ground below', () => {
        const model = terrain(valley(20));
        const { bridges, roads } = lay([west, bridge, east], model);
        const { positions } = buildRoads(roads, model, style, bridges);

        expect(positions.filter((_, i) => i % 3 === 0).every((x) => Math.abs(x) > 59)).toBe(true);
    });
});
