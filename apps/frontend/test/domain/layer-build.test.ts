import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import { DEFAULT_RENDERING_STYLE as style } from '@/domain/rendering-style';
import { buildTerrainModel } from '@/domain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const line = [
    { lon: 9.86, lat: 47.3 },
    { lon: 9.9, lat: 47.31 },
];

describe('buildLayerGeometry', () => {
    it('builds every kind of layer from plain data', () => {
        const builds: LayerBuild[] = [
            { kind: 'lifts', features: [{ kind: 'lift', liftType: 't-bar', lines: [line] }], stationPins: true, style },
            {
                kind: 'runs',
                features: [{ kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [line] }],
                style,
            },
            {
                kind: 'buildings',
                buildings: [{ id: 'node/1', category: 'hut', shape: { type: 'point', position: line[0]! } }],
                style,
            },
            { kind: 'forest', landCover: [], clearings: { skiFeatures: [], buildings: [] }, style },
            { kind: 'rocks', landCover: [], cliffs: [{ id: 'way/1', line }], style },
            { kind: 'trees', trees: [{ id: 'node/2', type: 'tree', position: line[0]! }], style },
            { kind: 'avalanche-barriers', barriers: [{ id: 'way/2', line }], style },
        ];

        const geometries = builds.map((build) => buildLayerGeometry(build, model));

        expect(geometries[0]!.lines.some((part) => part.positions.length > 0)).toBe(true);
        expect(geometries[1]!.surfaces.some((surface) => surface.positions.length > 0)).toBe(true);
        for (const index of [2, 5, 6]) expect(geometries[index]!.smallObjects.length).toBeGreaterThan(0);
        expect(geometries[4]!.solids[0]!.positions.length).toBeGreaterThan(0);
        expect(geometries[3]!.solids[0]!.positions).toHaveLength(0);
    });

    it('adds the hover targets to the lift and run layers and the station outlines to the buildings (FR-FEAT-008)', () => {
        const lifts = buildLayerGeometry(
            { kind: 'lifts', features: [{ kind: 'lift', liftType: 'gondola', lines: [line] }], stationPins: true, style },
            model
        );
        const runs = buildLayerGeometry(
            { kind: 'runs', features: [{ kind: 'run', uses: ['downhill'], isArea: false, lines: [line] }], style },
            model
        );
        const buildings = buildLayerGeometry(
            {
                kind: 'buildings',
                buildings: [{ id: 'node/1', category: 'lift-station', shape: { type: 'point', position: line[0]! } }],
                style,
            },
            model
        );

        expect(lifts.targets.map((target) => target.info.kind)).toEqual(['lift']);
        // pins on the bottom and top station, hit as part of the lift
        expect(lifts.labels.map((label) => [label.kind, label.icon, label.targetId])).toEqual([
            ['pin', 'lift', lifts.targets[0]!.id],
            ['pin', 'lift', lifts.targets[0]!.id],
        ]);
        expect(lifts.targets[0]!.pickPins).toEqual(lifts.labels.map((label) => label.position));
        expect(lifts.labels[0]!.position.y).toBeLessThanOrEqual(lifts.labels[1]!.position.y);
        expect(runs.targets.map((target) => target.info.kind)).toEqual(['run']);
        expect(buildings.liftStations).toHaveLength(1);
    });

    it('survives structured cloning, like a message to a worker', () => {
        const build: LayerBuild = { kind: 'avalanche-barriers', barriers: [{ id: 'way/2', line }], style };

        expect(buildLayerGeometry(structuredClone(build), structuredClone(model))).toEqual(buildLayerGeometry(build, model));
    });
});
