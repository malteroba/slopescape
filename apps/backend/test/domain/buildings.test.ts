import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { BUILDINGS_LAYER, type Building, classifyBuilding, parseHeight, parseLevels } from '@/domain/buildings';
import type { OsmElement } from '@/domain/osm-element';
import { squareWay } from '~/fakes/fake-osm-element-source';

describe('classifyBuilding', () => {
    it.each([
        [{ building: 'yes', aerialway: 'station' }, 'lift-station'],
        [{ building: 'transportation' }, 'lift-station'],
        [{ building: 'yes', amenity: 'restaurant' }, 'hut'],
        [{ building: 'yes', tourism: 'alpine_hut' }, 'hut'],
        [{ building: 'hut' }, 'hut'],
        [{ building: 'yes', tourism: 'hotel' }, 'accommodation'],
        [{ building: 'hotel', amenity: 'restaurant' }, 'hut'],
        [{ building: 'chapel' }, 'religious'],
        [{ building: 'yes', amenity: 'place_of_worship' }, 'religious'],
        [{ building: 'house' }, 'residential'],
        [{ building: 'barn' }, 'outbuilding'],
        [{ building: 'yes' }, 'other'],
    ])('classifies %o as %s', (tags, category) => {
        expect(classifyBuilding(tags)).toBe(category);
    });
});

describe('parseHeight', () => {
    it.each([
        ['12', 12],
        ['12.5 m', 12.5],
        ['7,5', 7.5],
        ['10 ft', 3.048],
        ['tall', undefined],
        ['0', undefined],
        [undefined, undefined],
    ])('parses %s', (value, height) => {
        const parsed = parseHeight(value);
        if (height === undefined) expect(parsed).toBeUndefined();
        else expect(parsed).toBeCloseTo(height);
    });
});

describe('parseLevels', () => {
    it.each([
        ['2', 2],
        ['1.5', 1.5],
        ['-1', undefined],
        ['', undefined],
        [undefined, undefined],
    ])('parses %s', (value, levels) => {
        expect(parseLevels(value)).toBe(levels);
    });
});

describe('BUILDINGS_LAYER', () => {
    const build = (elements: OsmElement[]): Building[] => BUILDINGS_LAYER.toFeatures(elements, BoundingBox.create(9, 47, 10, 48));

    it('turns closed ways into footprints without the closing point', () => {
        const [building] = build([
            squareWay(1, { 'building': 'house', 'height': '9 m', 'building:levels': '3', 'name': 'Haus' }, [10, 47]),
        ]);

        expect(building).toMatchObject({ id: 'way/1', category: 'residential', name: 'Haus', height: 9, levels: 3 });
        expect(building?.shape).toMatchObject({ type: 'footprint' });
        expect(building?.shape.type === 'footprint' && building.shape.ring).toHaveLength(4);
    });

    it('skips open ways and building=no', () => {
        const open: OsmElement = {
            type: 'way',
            id: 2,
            tags: { building: 'yes' },
            geometry: [
                [10, 47],
                [10.001, 47],
            ],
        };

        expect(build([open, squareWay(3, { building: 'no' }, [10, 47])])).toEqual([]);
    });

    it('uses the closed outer rings of multipolygons', () => {
        const ring = squareWay(0, {}, [10, 47]);
        const geometry = ring.type === 'way' ? ring.geometry : [];
        const relation: OsmElement = {
            type: 'relation',
            id: 4,
            tags: { building: 'church' },
            members: [
                { role: 'outer', geometry },
                { role: 'inner', geometry },
                { role: 'outer', geometry: geometry.slice(0, 3) },
            ],
        };

        const buildings = build([relation]);

        expect(buildings).toHaveLength(1);
        expect(buildings[0]).toMatchObject({ id: 'relation/4', category: 'religious' });
    });

    it('emits station nodes outside footprints as oriented points', () => {
        const station: OsmElement = { type: 'node', id: 5, tags: { aerialway: 'station', name: 'Tal' }, position: [10, 47] };
        const lift: OsmElement = {
            type: 'way',
            id: 6,
            tags: { aerialway: 'chair_lift' },
            geometry: [
                [10, 47],
                [10, 47.01],
            ],
        };

        const buildings = build([station, lift]);

        expect(buildings).toHaveLength(1);
        expect(buildings[0]).toMatchObject({
            id: 'node/5',
            category: 'lift-station',
            name: 'Tal',
            shape: { type: 'point', position: [10, 47] },
        });
        const shape = buildings[0]?.shape;
        expect(shape?.type === 'point' && shape.bearingDeg).toBeCloseTo(0);
    });

    it('gives the bearing at the top station from the previous lift point', () => {
        const station: OsmElement = { type: 'node', id: 5, tags: { aerialway: 'station' }, position: [10.01, 47] };
        const lift: OsmElement = {
            type: 'way',
            id: 6,
            tags: { aerialway: 'gondola' },
            geometry: [
                [10, 47],
                [10.01, 47],
            ],
        };

        const shape = build([station, lift])[0]?.shape;

        expect(shape?.type === 'point' && shape.bearingDeg).toBeCloseTo(90);
    });

    it('marks the building around a station node as lift station', () => {
        const station: OsmElement = { type: 'node', id: 5, tags: { aerialway: 'station' }, position: [10, 47] };

        const buildings = build([squareWay(1, { building: 'yes' }, [10, 47]), station]);

        expect(buildings).toHaveLength(1);
        expect(buildings[0]).toMatchObject({ id: 'way/1', category: 'lift-station' });
    });

    it('keeps the category of a classified building next to a station', () => {
        const station: OsmElement = { type: 'node', id: 5, tags: { aerialway: 'station' }, position: [10.0002, 47] };

        const buildings = build([squareWay(1, { building: 'yes', amenity: 'restaurant' }, [10, 47]), station]);

        expect(buildings).toHaveLength(1);
        expect(buildings[0]?.category).toBe('hut');
    });

    it('does not turn lift lines into buildings', () => {
        const lift: OsmElement = {
            type: 'way',
            id: 6,
            tags: { aerialway: 'gondola' },
            geometry: [
                [10, 47],
                [10.01, 47],
                [10, 47],
            ],
        };

        expect(build([lift])).toEqual([]);
    });
});
