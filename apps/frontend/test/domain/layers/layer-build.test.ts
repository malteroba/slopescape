import { describe, expect, it } from 'vitest';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layers/layer-build';
import type { Building } from '@/domain/map-data/building';
import { LABEL_CATEGORIES } from '@/domain/map-data/label-category';
import type { Poi } from '@/domain/map-data/poi';
import type { GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE as style } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const line = [
    { lon: 9.86, lat: 47.3 },
    { lon: 9.9, lat: 47.31 },
];

describe('buildLayerGeometry', () => {
    it('gives the texts of every layer in the chosen units (FR-SET-004)', () => {
        const units = 'imperial';
        const poi = (id: string, kind: string, category: Poi['category']): Poi => ({ id, kind, category, position: line[0]! });
        const pins = { publicTransportPins: true, parkingPins: true };
        const builds: LayerBuild[] = [
            { kind: 'runs', features: [{ kind: 'run', uses: ['downhill'], isArea: false, lines: [line] }], units, style },
            {
                kind: 'lift-targets',
                features: [{ kind: 'lift', liftType: 't-bar', durationS: 300, lines: [line] }],
                buildings: [],
                stationPins: false,
                units,
                style,
            },
            { kind: 'restaurants', pois: [poi('node/1', 'restaurant', 'gastronomy')], buildings: [], pins: true, units, style },
            { kind: 'ski-services', pois: [poi('node/2', 'ski_rental', 'ski-services')], buildings: [], pins: true, units, style },
            { kind: 'medical', pois: [poi('node/5', 'pharmacy', 'safety')], buildings: [], pins: true, units, style },
            { kind: 'transport', pois: [poi('node/3', 'bus_stop', 'transport')], buildings: [], busRoutes: [], ...pins, units, style },
        ];

        for (const build of builds) {
            const { targets } = buildLayerGeometry(build, model);
            const values = targets.flatMap(({ info }) => [...(info.keyFigures ?? []), ...info.facts].map((fact) => fact.value));
            expect(values.some((value) => / (ft|mi)\b/.test(value))).toBe(true);
            expect(values.filter((value) => / (m|km|m\/s)\b/.test(value))).toEqual([]);
            // the heights of a run are only in its elevation profile
            if (build.kind === 'runs') expect(targets[0]!.info.elevationProfile!.units).toBe(units);
        }
        const places = [{ id: 'node/4', name: 'Damüls', kind: 'village' as const, position: line[0]! }];
        const { labels } = buildLayerGeometry({ kind: 'labels', landmarks: { peaks: [], places, attribution: '' }, units, style }, model);
        expect(labels[0]!.subtitle).toMatch(/ ft$/);
    });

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
                roads: [],
                tunnels: [],
                buildings: [{ id: 'node/1', category: 'hut', shape: { type: 'point', position: line[0]! } }],
                style,
            },
            { kind: 'forest', landCover: [], clearings: { skiFeatures: [], buildings: [], roads: [], water: [] }, style },
            {
                kind: 'rocks',
                landCover: [],
                cliffs: [{ id: 'way/1', line }],
                clearings: { skiFeatures: [], buildings: [], roads: [], water: [] },
                style,
            },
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

    it('puts snow on the roofs, the forest canopy, the boulders and the cliffs, but not on the trees', () => {
        const forest = buildLayerGeometry(
            { kind: 'forest', landCover: [], clearings: { skiFeatures: [], buildings: [], roads: [], water: [] }, style },
            model
        );
        const buildings = buildLayerGeometry(
            {
                kind: 'buildings',
                roads: [],
                tunnels: [],
                buildings: [{ id: 'node/1', category: 'hut', shape: { type: 'point', position: line[0]! } }],
                style,
            },
            model
        );
        const trees = buildLayerGeometry({ kind: 'trees', trees: [{ id: 'node/2', type: 'tree', position: line[0]! }], style }, model);
        const rocks = buildLayerGeometry(
            {
                kind: 'rocks',
                landCover: [],
                cliffs: [{ id: 'way/1', line }],
                clearings: { skiFeatures: [], buildings: [], roads: [], water: [] },
                style,
            },
            model
        );

        expect(forest.solids[0]!.snow?.amount).toBe(style.forest.snowCover);
        expect(buildings.smallObjects[0]!.mesh.snow?.amount).toBe(style.buildings.snowCover);
        expect(trees.smallObjects[0]!.mesh.snow).toBeUndefined();
        expect(rocks.solids[0]!.snow?.amount).toBe(style.cliffs.snowCover);
    });

    it('hides the pylons of aerial lifts beyond their own distance, the cables never (NFR-PERF-005)', () => {
        // three pylons on 3 km: the first two are 40 m apart, the third is in another tile
        const nodes = [9.86, 9.87, 9.8705, 9.89, 9.9].map((lon) => ({ lon, lat: 47.3 }));
        const own = { ...style, smallObjects: { ...style.smallObjects, pylonDistance: 1234 } };
        const lift = { kind: 'lift' as const, liftType: 'chair_lift', lines: [nodes] };
        const { lines, solids, smallObjects } = buildLayerGeometry({ kind: 'lifts', features: [lift], style: own }, model);

        const pylonVertices = 2 * 10 * 3;
        expect(smallObjects.map((tile) => tile.mesh.positions.length / 3 / pylonVertices).sort()).toEqual([1, 2]);
        expect(smallObjects.map((tile) => tile.maxDistance)).toEqual([1234, 1234]);
        expect(solids).toEqual([]);
        expect(lines[0]!.positions.length).toBeGreaterThan(0);
        expect(lines[0]!.maxViewDistance).toBeUndefined();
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
                roads: [],
                tunnels: [],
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

    it('gives the flags and pins of every label category their own distance (FR-FEAT-008)', () => {
        const distances = { ...style.labels.categoryMaxDistances };
        LABEL_CATEGORIES.forEach((category, i) => (distances[category] = 1000 + i));
        const own = { ...style, labels: { ...style.labels, peakTopFraction: 1, categoryMaxDistances: distances } };
        const position = line[0]!;
        const poi = (kind: string, category: Poi['category'], id = 'node/1'): Poi => ({ id, kind, category, position });
        const gondola = { kind: 'lift' as const, liftType: 'gondola', lines: [line] };
        const station: Building = { id: 'node/2', category: 'lift-station', shape: { type: 'point', position } };
        const shown = (build: LayerBuild): (number | undefined)[] =>
            buildLayerGeometry(build, model).labels.map((label) => label.maxDistance);
        const common = { buildings: [], pins: true, style: own };
        const landmarks = {
            peaks: [{ id: 'node/3', kind: 'peak' as const, name: 'Valluga', elevationM: 9000, position }],
            places: [{ id: 'node/4', kind: 'village' as const, name: 'Lech', position }],
            attribution: '',
        };

        expect(shown({ kind: 'labels', landmarks, style: own })).toEqual([distances.places, distances.peaks]);
        expect(shown({ kind: 'restaurants', pois: [poi('restaurant', 'gastronomy')], ...common })).toEqual([distances.restaurants]);
        expect(shown({ kind: 'ski-services', pois: [poi('ski', 'ski-services')], ...common })).toEqual([distances['ski-services']]);
        expect(shown({ kind: 'medical', pois: [poi('doctors', 'safety')], ...common })).toEqual([distances.medical]);
        expect(shown({ kind: 'lift-targets', features: [gondola], buildings: [station], stationPins: true, style: own })).toEqual([
            distances['lift-stations'],
        ]);
        const transport = {
            kind: 'transport' as const,
            buildings: [],
            busRoutes: [],
            publicTransportPins: true,
            parkingPins: true,
            style: own,
        };
        expect(shown({ ...transport, pois: [poi('bus_stop', 'transport')] })).toEqual([distances['public-transport']]);
        expect(shown({ ...transport, pois: [poi('parking', 'transport')] })).toEqual([distances.parking]);
    });

    it('survives structured cloning, like a message to a worker', () => {
        const build: LayerBuild = { kind: 'avalanche-barriers', barriers: [{ id: 'way/2', line }], style };

        expect(buildLayerGeometry(structuredClone(build), structuredClone(model))).toEqual(buildLayerGeometry(build, model));
    });
});
