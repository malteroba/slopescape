import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { TREES_LAYER, type Tree, parseLeafType } from '@/domain/trees';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Tree[] => TREES_LAYER.toFeatures(elements, BOX);

describe('parseLeafType', () => {
    it.each([
        ['needleleaved', 'needleleaved'],
        ['broadleaved', 'broadleaved'],
        ['mixed', undefined],
        ['leafless', undefined],
        [undefined, undefined],
    ])('parses %s as %s', (value, leafType) => {
        expect(parseLeafType(value)).toBe(leafType);
    });
});

describe('TREES_LAYER (FR-FEAT-010)', () => {
    it('selects tree nodes and tree-row ways', () => {
        expect(TREES_LAYER.id).toBe('trees');
        expect(TREES_LAYER.selectors).toEqual([
            { types: ['node'], key: 'natural', value: 'tree' },
            { types: ['way'], key: 'natural', value: 'tree_row' },
        ]);
    });

    it('builds single trees with leaf type and height', () => {
        const trees = build([
            { type: 'node', id: 1, tags: { natural: 'tree', leaf_type: 'broadleaved', height: '14 m' }, position: [9.88, 47.28] },
        ]);

        expect(trees).toEqual([{ id: 'node/1', type: 'tree', position: [9.88, 47.28], leafType: 'broadleaved', height: 14 }]);
    });

    it('leaves unknown leaf types and heights out', () => {
        const [tree] = build([
            { type: 'node', id: 1, tags: { natural: 'tree', leaf_type: 'mixed', height: 'tall' }, position: [9.88, 47.28] },
        ]);

        expect(tree).toEqual({ id: 'node/1', type: 'tree', position: [9.88, 47.28] });
    });

    it('drops trees outside the box and other elements', () => {
        const trees = build([
            { type: 'node', id: 1, tags: { natural: 'tree' }, position: [9.95, 47.28] },
            { type: 'node', id: 2, tags: { natural: 'peak' }, position: [9.88, 47.28] },
        ]);

        expect(trees).toEqual([]);
    });

    it('clips tree rows to the box', () => {
        const [row, ...rest] = build([
            {
                type: 'way',
                id: 3,
                tags: { natural: 'tree_row', leaf_type: 'needleleaved' },
                geometry: [
                    [9.88, 47.28],
                    [9.95, 47.28],
                ],
            },
        ]);

        expect(rest).toEqual([]);
        expect(row).toMatchObject({ id: 'way/3', type: 'row', leafType: 'needleleaved' });
        expect(row?.type === 'row' && row.line).toEqual([
            [9.88, 47.28],
            [9.89, 47.28],
        ]);
    });
});
