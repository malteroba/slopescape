import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { PEAKS_LAYER, type Peak, parseElevation } from '@/domain/peaks';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Peak[] => PEAKS_LAYER.toFeatures(elements, BOX);
const node = (id: number, tags: Record<string, string>, position: [number, number] = [9.88, 47.28]): OsmElement => ({
    type: 'node',
    id,
    tags,
    position,
});

describe('PEAKS_LAYER (FR-FEAT-015)', () => {
    it('selects peak and saddle nodes', () => {
        expect(PEAKS_LAYER.id).toBe('peaks');
        expect(PEAKS_LAYER.selectors).toEqual([
            { types: ['node'], key: 'natural', value: 'peak' },
            { types: ['node'], key: 'natural', value: 'saddle' },
        ]);
    });

    it('keeps kind, name and elevation when mapped', () => {
        expect(build([node(1, { natural: 'peak', name: ' Zehnerkarspitze ', ele: '2386' }), node(2, { natural: 'saddle' })])).toEqual([
            { id: 'node/1', kind: 'peak', position: [9.88, 47.28], name: 'Zehnerkarspitze', elevationM: 2386 },
            { id: 'node/2', kind: 'saddle', position: [9.88, 47.28] },
        ]);
    });

    it('drops other nodes and nodes outside the box', () => {
        expect(build([node(1, { natural: 'tree' }), node(2, { natural: 'peak' }, [9.9, 47.28])])).toEqual([]);
    });
});

describe('parseElevation', () => {
    it.each([
        ['2526', 2526],
        ['2526.4', 2526.4],
        ['2526,4', 2526.4],
        ['2526 m', 2526],
        ['ca. 2500', undefined],
        ['12000', undefined],
        [undefined, undefined],
    ])('parses %s', (value, expected) => {
        expect(parseElevation(value)).toBe(expected);
    });
});
