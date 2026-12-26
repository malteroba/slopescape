import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { PATHS_LAYER, type Path } from '@/domain/paths';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Path[] => PATHS_LAYER.toFeatures(elements, BOX);
const line: [number, number][] = [
    [9.88, 47.28],
    [9.881, 47.28],
];
const way = (id: number, tags: Record<string, string>): OsmElement => ({ type: 'way', id, tags, geometry: line });

describe('PATHS_LAYER (FR-FEAT-018)', () => {
    it('selects minor roads, tracks and paths', () => {
        expect(PATHS_LAYER.id).toBe('paths');
        expect(PATHS_LAYER.selectors).toContainEqual({ types: ['way'], key: 'highway', value: 'track' });
        expect(PATHS_LAYER.selectors).toHaveLength(6);
    });

    it('keeps the class', () => {
        expect(build([way(1, { highway: 'residential' }), way(2, { highway: 'path' })])).toEqual([
            { id: 'way/1', pathClass: 'residential', line },
            { id: 'way/2', pathClass: 'path', line },
        ]);
    });

    it('keeps tunnels and galleries of residential and unclassified roads only (FR-FEAT-022)', () => {
        const paths = build([
            way(1, { highway: 'residential', tunnel: 'yes' }),
            way(2, { highway: 'unclassified', tunnel: 'avalanche_protector' }),
            way(3, { highway: 'service', tunnel: 'yes' }),
            way(4, { highway: 'footway', covered: 'yes' }),
            way(5, { highway: 'residential', tunnel: 'building_passage' }),
        ]);

        expect(paths.map(({ id, structure }) => [id, structure])).toEqual([
            ['way/1', 'tunnel'],
            ['way/2', 'gallery'],
        ]);
    });

    it('keeps and marks bridges of all classes (FR-FEAT-024)', () => {
        const paths = build([way(1, { highway: 'service', bridge: 'yes' }), way(2, { highway: 'track', bridge: 'yes' })]);

        expect(paths.map(({ id, structure }) => [id, structure])).toEqual([
            ['way/1', 'bridge'],
            ['way/2', 'bridge'],
        ]);
    });

    it('drops main roads, tunnels, parking aisles and driveways', () => {
        const paths = build([
            way(1, { highway: 'primary' }),
            way(2, { highway: 'track', tunnel: 'yes' }),
            way(3, { highway: 'service', service: 'parking_aisle' }),
            way(4, { highway: 'service', service: 'driveway' }),
            way(5, { highway: 'service' }),
        ]);

        expect(paths.map((path) => path.id)).toEqual(['way/5']);
    });
});
