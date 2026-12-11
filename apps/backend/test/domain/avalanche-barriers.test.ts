import { describe, expect, it } from 'vitest';
import { AVALANCHE_BARRIERS_LAYER, type AvalancheBarrier } from '@/domain/avalanche-barriers';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): AvalancheBarrier[] => AVALANCHE_BARRIERS_LAYER.toFeatures(elements, BOX);
const line: [number, number][] = [
    [9.88, 47.28],
    [9.881, 47.28],
];

describe('AVALANCHE_BARRIERS_LAYER (FR-FEAT-011)', () => {
    it('selects avalanche fences and avalanche protection ways', () => {
        expect(AVALANCHE_BARRIERS_LAYER.id).toBe('avalanche-barriers');
        expect(AVALANCHE_BARRIERS_LAYER.selectors).toEqual([
            { types: ['way'], key: 'fence', value: 'avalanche' },
            { types: ['way'], key: 'man_made', value: 'avalanche_protection' },
            { types: ['way'], key: 'avalanche_protection' },
        ]);
    });

    it.each<Record<string, string>>([
        { barrier: 'fence', fence: 'avalanche' },
        { man_made: 'avalanche_protection' },
        { avalanche_protection: 'snow_bridge' },
    ])('builds barriers from %o', (tags) => {
        expect(build([{ type: 'way', id: 1, tags, geometry: line }])).toEqual([{ id: 'way/1', line }]);
    });

    it('drops other elements', () => {
        const barriers = build([
            { type: 'way', id: 1, tags: { barrier: 'fence' }, geometry: line },
            { type: 'node', id: 2, tags: { man_made: 'avalanche_protection' }, position: [9.88, 47.28] },
        ]);

        expect(barriers).toEqual([]);
    });

    it('clips barriers to the box', () => {
        const barriers = build([
            {
                type: 'way',
                id: 3,
                tags: { fence: 'avalanche' },
                geometry: [
                    [9.88, 47.28],
                    [9.95, 47.28],
                ],
            },
        ]);

        expect(barriers).toEqual([
            {
                id: 'way/3',
                line: [
                    [9.88, 47.28],
                    [9.89, 47.28],
                ],
            },
        ]);
    });
});
