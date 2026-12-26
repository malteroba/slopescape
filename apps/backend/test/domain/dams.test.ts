import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { DAMS_LAYER, type Dam } from '@/domain/dams';
import type { LonLat, OsmElement, OsmTags } from '@/domain/osm-element';

const BOX = BoundingBox.create(12.7, 47.19, 12.73, 47.2);
const build = (elements: OsmElement[]): Dam[] => DAMS_LAYER.toFeatures(elements, BOX);
const ring: LonLat[] = [
    [12.717, 47.197],
    [12.721, 47.197],
    [12.721, 47.1972],
    [12.717, 47.1972],
];
const closed: LonLat[] = [...ring, ring[0]!];
const way = (tags: OsmTags, geometry: LonLat[] = closed): OsmElement => ({ type: 'way', id: 1, tags, geometry });

describe('DAMS_LAYER (FR-FEAT-025)', () => {
    it('selects dams', () => {
        expect(DAMS_LAYER.id).toBe('dams');
        expect(DAMS_LAYER.selectors).toEqual([{ types: ['way', 'relation'], key: 'waterway', value: 'dam' }]);
    });

    it('builds dams from closed ways', () => {
        expect(build([way({ waterway: 'dam', material: 'concrete' })])).toEqual([{ id: 'way/1', ring }]);
    });

    it('builds dams from multipolygons', () => {
        const relation: OsmElement = {
            type: 'relation',
            id: 2,
            tags: { type: 'multipolygon', waterway: 'dam' },
            members: [
                { type: 'way', ref: 3, role: 'outer', geometry: closed.slice(0, 3) },
                { type: 'way', ref: 4, role: 'outer', geometry: closed.slice(2) },
            ],
        };

        expect(build([relation]).map(({ id, ring }) => [id, ring.length])).toEqual([['relation/2', 4]]);
    });

    it('drops dams mapped as a line and other elements', () => {
        expect(build([way({ waterway: 'dam' }, ring), way({ waterway: 'weir' })])).toEqual([]);
    });

    it.each<OsmTags>([{ 'dam:type': 'embankment' }, { 'dam:type': 'rock-fill' }, { material: 'earth' }])(
        'drops embankments (%o)',
        (tags) => {
            expect(build([way({ waterway: 'dam', ...tags })])).toEqual([]);
        }
    );

    it('drops dams that leave the box', () => {
        expect(build([way({ waterway: 'dam' }, [...ring.slice(0, 2), [12.74, 47.1972], ring[3]!, ring[0]!])])).toEqual([]);
    });
});
