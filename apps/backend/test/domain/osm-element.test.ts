import { describe, expect, it } from 'vitest';
import {
    type OsmElement,
    type OsmRelationMember,
    matchesAnySelector,
    matchesSelector,
    mergeElements,
    overlapsBox,
} from '@/domain/osm-element';

const node = (tags: Record<string, string>): OsmElement => ({ type: 'node', id: 1, tags, position: [9.8, 47.2] });

describe('matchesSelector', () => {
    it.each<[Record<string, string>, boolean]>([
        [{ natural: 'tree' }, true],
        [{ natural: 'rock' }, true],
        [{ building: 'yes' }, false],
    ])('matches a key selector against %o', (tags, expected) => {
        expect(matchesSelector(node(tags), { types: ['node'], key: 'natural' })).toBe(expected);
    });

    it.each<[Record<string, string>, boolean]>([
        [{ natural: 'tree' }, true],
        [{ natural: 'rock' }, false],
    ])('matches a key=value selector against %o', (tags, expected) => {
        expect(matchesSelector(node(tags), { types: ['node'], key: 'natural', value: 'tree' })).toBe(expected);
    });

    it('rejects other element types', () => {
        expect(matchesSelector(node({ building: 'yes' }), { types: ['way', 'relation'], key: 'building' })).toBe(false);
    });
});

describe('matchesAnySelector', () => {
    it('matches when one selector matches', () => {
        const selectors = [
            { types: ['way'] as const, key: 'building' },
            { types: ['node'] as const, key: 'natural', value: 'tree' },
        ];

        expect(matchesAnySelector(node({ natural: 'tree' }), selectors)).toBe(true);
        expect(matchesAnySelector(node({ natural: 'peak' }), selectors)).toBe(false);
    });
});

describe('overlapsBox', () => {
    const box = { minLon: 9, minLat: 47, maxLon: 10, maxLat: 48 };
    const way = (geometry: [number, number][]): OsmElement => ({ type: 'way', id: 2, tags: {}, geometry });

    it.each<[string, OsmElement, boolean]>([
        ['a node inside', node({}), true],
        ['a node outside', { type: 'node', id: 1, tags: {}, position: [10.5, 47.5] }, false],
        [
            'a way crossing the edge',
            way([
                [8.5, 47.5],
                [9.5, 47.5],
            ]),
            true,
        ],
        [
            'a way outside',
            way([
                [10.5, 47.5],
                [11, 47.5],
            ]),
            false,
        ],
        [
            'a relation with a member inside',
            { type: 'relation', id: 3, tags: {}, members: [{ role: 'outer', geometry: [[9.5, 47.5]] }] },
            true,
        ],
        ['an element without coordinates', { type: 'relation', id: 4, tags: {}, members: [] }, true],
    ])('%s → %s', (_, element, expected) => {
        expect(overlapsBox(element, box)).toBe(expected);
    });
});

describe('mergeElements', () => {
    it('joins the members of a route cut into tiles, every member once', () => {
        const platform = { type: 'node' as const, ref: 1, role: 'platform', geometry: [[0, 0] as const] };
        const west = { type: 'way' as const, ref: 2, role: '', geometry: [[0, 0] as const, [1, 0] as const] };
        const east = { type: 'way' as const, ref: 2, role: '', geometry: [[1, 0] as const, [2, 0] as const] };
        const tags = { type: 'route', route: 'bus' };

        const merged = mergeElements([
            [{ type: 'relation', id: 7, tags, members: [platform, west] }],
            [{ type: 'relation', id: 7, tags, members: [platform, east] }],
        ]);

        expect(merged).toEqual([{ type: 'relation', id: 7, tags, members: [platform, west, east] }]);
    });

    it('puts the joined members of a route back in its order', () => {
        const tags = { type: 'route', route: 'bus' };
        const stop = (ref: number, index: number): OsmRelationMember => ({
            type: 'node' as const,
            ref,
            role: 'platform',
            geometry: [[ref, 0] as const],
            index,
        });

        const merged = mergeElements([
            [{ type: 'relation', id: 7, tags, members: [stop(3, 2), stop(4, 3)] }],
            [{ type: 'relation', id: 7, tags, members: [stop(1, 0), stop(2, 1)] }],
        ]);

        expect(merged[0]?.type === 'relation' && merged[0].members.map((m) => m.ref)).toEqual([1, 2, 3, 4]);
    });

    it('keeps the first occurrence of each type and id', () => {
        const a = node({ name: 'a' });
        const b = node({ name: 'b' });
        const way: OsmElement = { type: 'way', id: 1, tags: {}, geometry: [] };

        expect(mergeElements([[a, way], [b]])).toEqual([a, way]);
    });
});
