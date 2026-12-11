import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { CLIFFS_LAYER, type Cliff } from '@/domain/cliffs';
import type { OsmElement } from '@/domain/osm-element';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Cliff[] => CLIFFS_LAYER.toFeatures(elements, BOX);
const line: [number, number][] = [
    [9.88, 47.28],
    [9.881, 47.28],
];

describe('CLIFFS_LAYER (FR-FEAT-012)', () => {
    it('selects cliff ways', () => {
        expect(CLIFFS_LAYER.id).toBe('cliffs');
        expect(CLIFFS_LAYER.selectors).toEqual([{ types: ['way'], key: 'natural', value: 'cliff' }]);
    });

    it('builds cliffs from natural=cliff ways', () => {
        expect(build([{ type: 'way', id: 1, tags: { natural: 'cliff' }, geometry: line }])).toEqual([{ id: 'way/1', line }]);
    });

    it('drops other elements', () => {
        const cliffs = build([
            { type: 'way', id: 1, tags: { natural: 'ridge' }, geometry: line },
            { type: 'node', id: 2, tags: { natural: 'cliff' }, position: [9.88, 47.28] },
        ]);

        expect(cliffs).toEqual([]);
    });

    it('clips cliffs to the box', () => {
        const cliffs = build([
            {
                type: 'way',
                id: 3,
                tags: { natural: 'cliff' },
                geometry: [
                    [9.88, 47.28],
                    [9.95, 47.28],
                ],
            },
        ]);

        expect(cliffs).toEqual([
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
