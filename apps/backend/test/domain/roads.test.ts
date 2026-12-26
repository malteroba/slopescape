import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { ROADS_LAYER, type Road } from '@/domain/roads';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Road[] => ROADS_LAYER.toFeatures(elements, BOX);
const line: [number, number][] = [
    [9.88, 47.28],
    [9.881, 47.28],
];
const way = (id: number, tags: Record<string, string>): OsmElement => ({ type: 'way', id, tags, geometry: line });

describe('ROADS_LAYER (FR-FEAT-014)', () => {
    it('selects the main road classes and their ramps', () => {
        expect(ROADS_LAYER.id).toBe('roads');
        expect(ROADS_LAYER.selectors).toContainEqual({ types: ['way'], key: 'highway', value: 'tertiary' });
        expect(ROADS_LAYER.selectors).toContainEqual({ types: ['way'], key: 'highway', value: 'motorway_link' });
        expect(ROADS_LAYER.selectors).toHaveLength(10);
    });

    it('keeps the class, counting ramps as their class', () => {
        expect(build([way(1, { highway: 'primary' }), way(2, { highway: 'trunk_link' })])).toEqual([
            { id: 'way/1', roadClass: 'primary', line },
            { id: 'way/2', roadClass: 'trunk', line },
        ]);
    });

    it('marks tunnels and galleries, drops minor roads and passages through buildings (FR-FEAT-022)', () => {
        const roads = build([
            way(1, { highway: 'residential' }),
            way(2, { highway: 'primary', tunnel: 'yes' }),
            way(3, { highway: 'primary', tunnel: 'avalanche_protector' }),
            way(4, { highway: 'primary', covered: 'yes' }),
            way(5, { highway: 'primary', tunnel: 'no' }),
            way(6, { highway: 'primary', tunnel: 'building_passage' }),
            way(7, { highway: 'primary', tunnel: 'yes', covered: 'yes' }),
        ]);

        expect(roads.map(({ id, structure }) => [id, structure])).toEqual([
            ['way/2', 'tunnel'],
            ['way/3', 'gallery'],
            ['way/4', 'gallery'],
            ['way/5', undefined],
            ['way/7', 'tunnel'],
        ]);
    });

    it('marks bridges, roofed ones as galleries (FR-FEAT-024)', () => {
        const roads = build([
            way(1, { highway: 'primary', bridge: 'yes' }),
            way(2, { highway: 'primary', bridge: 'viaduct' }),
            way(3, { highway: 'primary', bridge: 'no' }),
            way(4, { highway: 'primary', bridge: 'yes', covered: 'yes' }),
        ]);

        expect(roads.map(({ id, structure }) => [id, structure])).toEqual([
            ['way/1', 'bridge'],
            ['way/2', 'bridge'],
            ['way/3', undefined],
            ['way/4', 'gallery'],
        ]);
    });

    it('clips roads to the box', () => {
        const roads = build([
            {
                type: 'way',
                id: 1,
                tags: { highway: 'secondary' },
                geometry: [
                    [9.86, 47.28],
                    [9.88, 47.28],
                ],
            },
        ]);

        expect(roads).toHaveLength(1);
        expect(roads[0]!.line[0]![0]).toBeCloseTo(9.87, 9);
    });
});
