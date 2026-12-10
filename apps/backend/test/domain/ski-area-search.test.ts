import { describe, expect, it } from 'vitest';
import { damerauLevenshtein, normalizeSearchText, rankSkiAreas, toSearchable } from '@/domain/ski-area-search';
import { skiArea } from '~/fakes/ski-area-fixtures';

const entries = [
    skiArea({ id: 'a', name: 'Damüls Mellau Faschina', liftCount: 30 }),
    skiArea({ id: 'b', name: 'Mellau Loipe', activities: ['nordic'], liftCount: 0 }),
    skiArea({ id: 'c', name: 'Dolomiti Superski', liftCount: 450 }),
    skiArea({ id: 'd', name: 'Ski Arlberg', liftCount: 88 }),
    skiArea({ id: 'e', name: 'Arlberg', liftCount: 2 }),
    skiArea({ id: 'f', name: 'Großglockner Heiligenblut', liftCount: 8 }),
].map(toSearchable);

const ids = (query: string, limit = 10): string[] => rankSkiAreas(query, entries, limit).map((a) => a.id);

describe('normalizeSearchText', () => {
    it('removes case, diacritics and punctuation', () => {
        expect(normalizeSearchText('  Damüls-Mellau ')).toBe('damuls mellau');
        expect(normalizeSearchText('Großglockner / Øvre')).toBe('grossglockner ovre');
    });
});

describe('rankSkiAreas', () => {
    it('ranks exact > prefix > word prefix', () => {
        expect(ids('arlberg')).toEqual(['e', 'd']);
        expect(ids('mellau')).toEqual(['b', 'a']);
    });

    it('matches without diacritics', () => {
        expect(ids('damuls')).toEqual(['a']);
        expect(ids('grossgl')).toEqual(['f']);
    });

    it('tolerates typos and missing letters', () => {
        expect(ids('damul')).toEqual(['a']);
        expect(ids('dolomitti')).toEqual(['c']);
        expect(ids('superksi')).toEqual(['c']);
    });

    it('does not fuzzy-match short queries', () => {
        expect(ids('dax')).toEqual([]);
    });

    it('requires all words', () => {
        expect(ids('mellau faschina')).toEqual(['a']);
        expect(ids('mellau zermatt')).toEqual([]);
    });

    it('prefers downhill areas with more lifts on equal score', () => {
        const ties = [
            skiArea({ id: 'nordic', name: 'Ski Nord', activities: ['nordic'], liftCount: 50 }),
            skiArea({ id: 'small', name: 'Ski Klein', liftCount: 1 }),
            skiArea({ id: 'big', name: 'Ski Gross', liftCount: 40 }),
        ].map(toSearchable);
        expect(rankSkiAreas('ski', ties, 10).map((a) => a.id)).toEqual(['big', 'small', 'nordic']);
    });

    it('applies the limit and ignores empty queries', () => {
        expect(ids('a', 2)).toHaveLength(2);
        expect(ids(' - ')).toEqual([]);
    });
});

describe('damerauLevenshtein', () => {
    it('counts transpositions as one edit', () => {
        expect(damerauLevenshtein('ksi', 'ski')).toBe(1);
        expect(damerauLevenshtein('kitten', 'sitting')).toBe(3);
        expect(damerauLevenshtein('abcdef', 'uvwxyz', 2)).toBe(3);
    });
});
