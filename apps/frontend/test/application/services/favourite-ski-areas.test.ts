import { describe, expect, it } from 'vitest';
import { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';
import { FakeFavouriteStore } from '~/fakes/fake-favourites';

const area = (name: string): FavouriteSkiArea => ({ id: `id-${name}`, name, countryCode: 'AT', country: 'Austria' });

describe('FavouriteSkiAreas (FR-FAV-001)', () => {
    it('adds and removes a ski area, keeps it and tells about it', () => {
        const store = new FakeFavouriteStore([area('Warth')]);
        const favourites = new FavouriteSkiAreas(store);
        let changes = 0;
        favourites.onChange(() => changes++);

        favourites.toggle({ ...area('Damüls'), bbox: {} } as FavouriteSkiArea);

        expect(favourites.has('id-Damüls')).toBe(true);
        expect(favourites.list()).toEqual([area('Damüls'), area('Warth')]);
        expect(store.stored).toEqual([area('Warth'), area('Damüls')]);

        favourites.toggle(area('Warth'));

        expect(favourites.has('id-Warth')).toBe(false);
        expect(store.stored).toEqual([area('Damüls')]);
        expect(changes).toBe(2);
    });

    it('takes over changes made in another tab', () => {
        const store = new FakeFavouriteStore([area('Warth')]);
        const favourites = new FavouriteSkiAreas(store);
        let changes = 0;
        favourites.onChange(() => changes++);

        store.changeElsewhere([area('Damüls')]);

        expect(favourites.list()).toEqual([area('Damüls')]);
        expect(changes).toBe(1);
    });
});
