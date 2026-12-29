import { describe, expect, it } from 'vitest';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListEntry, type SkiAreaListQuery, toListEntry } from '@/domain/ski-areas/ski-area-list';
import { areasToName, densestPart, dotScale, extentOf, nearestPoint, placeLabels, shouldFitResults } from '@/domain/ski-areas/ski-area-map';

const query = (countries: string[], text = ''): SkiAreaListQuery => ({
    tab: 'map',
    filter: { ...NO_FILTER, countries, text },
    sort: DEFAULT_SORT,
});

const entry = (km: number): SkiAreaListEntry =>
    toListEntry({
        id: `a${km}`,
        name: `a${km}`,
        countryCode: 'AT',
        country: 'Austria',
        location: { lon: 11, lat: 47 },
        statistics: { runLengthKm: { easy: km } },
    });

describe('map of ski areas (FR-SEARCH-017)', () => {
    it('finds the extent of the results', () => {
        expect(extentOf([])).toBeUndefined();
        expect(
            extentOf([
                { lon: 10, lat: 47 },
                { lon: 7, lat: 46 },
                { lon: 12, lat: 45 },
            ])
        ).toEqual({ minLon: 7, minLat: 45, maxLon: 12, maxLat: 47 });
    });

    it('moves to the results for another country or when none is visible, else stays', () => {
        expect(shouldFitResults(query([]), undefined, true)).toBe(false);
        expect(shouldFitResults(query(['AT']), undefined, true)).toBe(true);
        expect(shouldFitResults(query(['AT']), query([]), true)).toBe(true);
        expect(shouldFitResults(query(['AT', 'CH']), query(['AT']), true)).toBe(true);
        expect(shouldFitResults(query(['AT'], 'a'), query(['AT']), true)).toBe(false);
        expect(shouldFitResults(query([]), query(['AT']), true)).toBe(false);
        expect(shouldFitResults(query([], 'a'), query([]), false)).toBe(true);
    });

    it('moves to the favourites when only they are chosen', () => {
        const all = query([]);
        const favourites: SkiAreaListQuery = { ...all, filter: { ...all.filter, favourites: true } };
        expect(shouldFitResults(favourites, all, true)).toBe(true);
        expect(shouldFitResults(favourites, favourites, true)).toBe(false);
        expect(shouldFitResults(all, favourites, true)).toBe(false);
    });

    it('finds the part with the most ski areas where not all fit', () => {
        const points = [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 105, y: 5 },
            { x: 110, y: 80 },
        ];
        expect(densestPart([], 10, 10)).toEqual([]);
        expect(densestPart(points, 200, 100)).toHaveLength(4);
        expect(densestPart(points, 20, 100)).toEqual(points.slice(1));
        expect(densestPart(points, 20, 20)).toEqual(points.slice(1, 3));
    });

    it('names all large ski areas, and small ones where there are few', () => {
        const large = Array.from({ length: 20 }, (_, i) => entry(100 - i));
        expect(areasToName([...large, entry(5)])).toEqual(large);
        expect(areasToName([entry(30), entry(5), entry(0)]).map(({ area }) => area.id)).toEqual(['a30', 'a5']);
    });

    it('names all favourites first, even small ones (FR-FAV-007)', () => {
        const large = Array.from({ length: 20 }, (_, i) => entry(100 - i));
        const favourites = [entry(30), entry(5), entry(0)].map((area) => ({ ...area, isFavourite: true }));
        expect(areasToName([...large, ...favourites])).toEqual([...favourites, ...large]);
    });

    it('draws smaller dots for large parts of the world', () => {
        expect(dotScale(4)).toBeLessThan(dotScale(6.5));
        expect(dotScale(9)).toBe(1);
    });

    it('places labels without overlaps, the first ones first', () => {
        const label = (id: string, x: number, y: number): { id: string; x: number; y: number; width: number; height: number } => ({
            id,
            x,
            y,
            width: 100,
            height: 26,
        });
        const placed = placeLabels([label('a', 0, 0), label('b', 90, 10), label('c', 120, 0), label('d', 0, 40), label('e', 20, -30)]);
        expect(placed.map(({ id }) => id)).toEqual(['a', 'c', 'd']);
    });

    it('finds the nearest point within reach', () => {
        const points = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
        ];
        expect(nearestPoint(points, { x: 7, y: 0 }, 5)).toBe(points[1]);
        expect(nearestPoint(points, { x: 5, y: 20 }, 5)).toBeUndefined();
    });
});
