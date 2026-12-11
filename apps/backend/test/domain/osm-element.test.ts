import { describe, expect, it } from 'vitest';
import { type OsmElement, matchesAnySelector, matchesSelector } from '@/domain/osm-element';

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
