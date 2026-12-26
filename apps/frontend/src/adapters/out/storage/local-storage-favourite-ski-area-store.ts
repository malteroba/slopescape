import type { FavouriteSkiAreaStore } from '@/application/ports/favourite-ski-area-store';
import { type FavouriteSkiArea, toFavourite } from '@/domain/ski-areas/favourites';
import { isStoredSkiArea } from './stored-ski-area';

/** `localStorage` key of the favourite ski areas. */
export const FAVOURITE_SKI_AREAS_KEY = 'slopescape.favouriteSkiAreas';

export type FavouriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Keeps the favourite ski areas in the browser storage (FR-FAV-001). Missing, blocked or corrupted storage means there are
 * none; malformed entries are skipped. The browser reports changes by other tabs as `storage` events of `events`.
 */
export class LocalStorageFavouriteSkiAreaStore implements FavouriteSkiAreaStore {
    constructor(
        private readonly storage: FavouriteStorage | undefined,
        private readonly events?: Pick<Window, 'addEventListener'>
    ) {}

    load(): FavouriteSkiArea[] {
        try {
            const raw = this.storage?.getItem(FAVOURITE_SKI_AREAS_KEY);
            const value: unknown = raw ? JSON.parse(raw) : [];
            return Array.isArray(value) ? value.filter(isStoredSkiArea).map(toFavourite) : [];
        } catch {
            return [];
        }
    }

    save(favourites: readonly FavouriteSkiArea[]): void {
        try {
            this.storage?.setItem(FAVOURITE_SKI_AREAS_KEY, JSON.stringify(favourites));
        } catch {
            // quota exceeded or storage blocked: the favourites last until the page is closed
        }
    }

    onChange(listener: () => void): void {
        this.events?.addEventListener('storage', ({ key }) => {
            // no key: the whole storage was cleared
            if (key === FAVOURITE_SKI_AREAS_KEY || key === null) listener();
        });
    }
}
