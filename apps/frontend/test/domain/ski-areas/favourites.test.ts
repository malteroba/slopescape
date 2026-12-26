import { describe, expect, it } from 'vitest';
import { type FavouriteSkiArea, searchFavourites, sortFavourites } from '@/domain/ski-areas/favourites';

const area = (name: string): FavouriteSkiArea => ({ id: name, name, countryCode: 'AT', country: 'Austria' });
const names = (areas: readonly FavouriteSkiArea[]): string[] => areas.map(({ name }) => name);

describe('favourites', () => {
    it('are sorted by name', () => {
        expect(names(sortFavourites([area('Zauchensee'), area('Ötztal'), area('Damüls')]))).toEqual(['Damüls', 'Ötztal', 'Zauchensee']);
    });

    describe('searchFavourites (FR-FAV-004)', () => {
        const all = [area('Bad Mellau'), area('Damüls-Mellau'), area('Mellau'), area('Obertauern')];

        it('finds the beginnings of words without accents, beginnings of the name first', () => {
            expect(names(searchFavourites('mel', all, 3))).toEqual(['Mellau', 'Bad Mellau', 'Damüls-Mellau']);
            expect(names(searchFavourites('DAMULS mel', all, 3))).toEqual(['Damüls-Mellau']);
        });

        it('keeps to the limit', () => {
            expect(searchFavourites('mel', all, 2)).toHaveLength(2);
        });

        it('finds nothing by parts of words, typos or an empty text', () => {
            for (const query of ['tauern', 'obretauern', ' - ']) expect(searchFavourites(query, all, 3)).toEqual([]);
        });
    });
});
