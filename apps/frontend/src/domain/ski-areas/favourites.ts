import { normalizeSearchText } from '@/domain/map-search/text-match';
import type { SkiArea } from './ski-area';

/** What is kept of a favourite (FR-FAV-001): enough to list and open it without a request. */
export type FavouriteSkiArea = Pick<SkiArea, 'id' | 'name' | 'countryCode' | 'country' | 'region' | 'locality' | 'otherPlaces'>;

/** Only what is kept, whatever else is known of the ski area. */
export const toFavourite = ({ id, name, countryCode, country, region, locality, otherPlaces }: FavouriteSkiArea): FavouriteSkiArea => ({
    id,
    name,
    countryCode,
    country,
    ...(region !== undefined && { region }),
    ...(locality !== undefined && { locality }),
    ...(otherPlaces !== undefined && { otherPlaces }),
});

const byName = new Intl.Collator('en');

export const sortFavourites = (favourites: readonly FavouriteSkiArea[]): FavouriteSkiArea[] =>
    favourites.toSorted((a, b) => byName.compare(a.name, b.name));

/**
 * The favourites with a word in their name beginning with each word of the query, those whose name begins with it first
 * (FR-FAV-004). Typos are left to the search of all ski areas, so that nothing far-fetched lies above the results in the region.
 */
export function searchFavourites(query: string, favourites: readonly FavouriteSkiArea[], limit: number): FavouriteSkiArea[] {
    const text = normalizeSearchText(query);
    if (text === '') return [];
    const tokens = text.split(' ');
    const matches = favourites.flatMap((area) => {
        const name = normalizeSearchText(area.name);
        const words = name.split(' ');
        return tokens.every((token) => words.some((word) => word.startsWith(token))) ? [{ area, isStart: name.startsWith(text) }] : [];
    });
    return matches
        .toSorted((a, b) => Number(b.isStart) - Number(a.isStart))
        .slice(0, limit)
        .map(({ area }) => area);
}
