import { describe, expect, it } from 'vitest';
import type { Building } from '@/domain/building';
import type { GeoPoint } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import { DEFAULT_RENDERING_STYLE as style } from '@/domain/rendering-style';
import type { SkiRun } from '@/domain/ski-feature';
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
            { kind: 'lifts', features: [{ kind: 'lift', liftType: 't-bar', lines: [line] }], style },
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
        const gondola = { kind: 'lift' as const, liftType: 'gondola', lines: [line] };
        const lifts = buildLayerGeometry({ kind: 'lifts', features: [gondola], style }, model);
        // a station building at each end, and a drag lift (flat on the ground) starting at the same building
        const station = (position: GeoPoint, id: string, name?: string): Building => ({
            id,
            category: 'lift-station',
            ...(name !== undefined && { name }),
            shape: { type: 'point', position },
        });
        const liftTargets = buildLayerGeometry(
            {
                kind: 'lift-targets',
                features: [
                    gondola,
                    { kind: 'lift', liftType: 't-bar', lines: [[line[0]!, { lon: line[0]!.lon, lat: line[0]!.lat + 0.002 }]] },
                ],
                buildings: [station(line[0]!, 'node/1'), station(line.at(-1)!, 'node/2', 'Bergstation Uga')],
                stationPins: true,
                style,
            },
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

        expect(lifts.targets).toEqual([]);
        expect(liftTargets.targets.map((target) => target.info.kind)).toEqual(['lift', 'lift']);
        // pins on the station buildings of the gondola only, named by station (by OSM where named), hit as part of it with the buildings
        const [gondolaTarget, tBar] = liftTargets.targets;
        expect(liftTargets.labels.map((label) => [label.kind, label.icon, label.targetId])).toEqual([
            ['pin', 'lift', gondolaTarget!.id],
            ['pin', 'lift', gondolaTarget!.id],
        ]);
        expect(liftTargets.labels.map((label) => label.title)).toEqual([
            `${gondolaTarget!.info.title} – Bottom station`,
            'Bergstation Uga',
        ]);
        expect(gondolaTarget!.pickAreas!.map((area) => area.title)).toEqual(liftTargets.labels.map((label) => label.title));
        expect(gondolaTarget!.pickPins!.map((pin) => pin.position)).toEqual(liftTargets.labels.map((label) => label.position));
        expect(gondolaTarget!.pickAreas).toHaveLength(2);
        expect(gondolaTarget!.pickAreas![0]!.anchor).toEqual(liftTargets.labels[0]!.position);
        expect(tBar!.pickPins).toBeUndefined();
        expect(tBar!.pickAreas).toBeUndefined();
        expect(runs.targets.map((target) => target.info.kind)).toEqual(['run']);
        expect(buildings.liftStations).toHaveLength(1);
    });

    it('estimates missing difficulties from all runs, then draws the shown categories only (FR-FEAT-013, Q11)', () => {
        const piece = (extra: Partial<SkiRun>): SkiRun => ({ kind: 'run', uses: ['downhill'], isArea: false, lines: [line], ...extra });
        const features = [
            piece({ ref: '3', difficulty: 'freeride' }),
            piece({ ref: '3', lines: [[line[1]!, { lon: 9.91, lat: 47.31 }]] }),
            piece({ uses: ['nordic'], ref: '9' }),
        ];

        const { targets } = buildLayerGeometry({ kind: 'runs', features, shownRuns: ['pistes'], style }, model);

        // the piece takes "freeride" from its hidden other piece, so it is no piste either; the nordic run is hidden
        expect(targets).toEqual([]);
        const all = buildLayerGeometry({ kind: 'runs', features, style }, model);
        expect(all.targets).toHaveLength(2);
    });

    it('survives structured cloning, like a message to a worker', () => {
        const build: LayerBuild = { kind: 'avalanche-barriers', barriers: [{ id: 'way/2', line }], style };

        expect(buildLayerGeometry(structuredClone(build), structuredClone(model))).toEqual(buildLayerGeometry(build, model));
    });
});
