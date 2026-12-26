import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';

/** The favourite ski areas, kept across reloads (FR-FAV-001). */
export interface FavouriteSkiAreaStore {
    load(): FavouriteSkiArea[];
    save(favourites: readonly FavouriteSkiArea[]): void;
    /** Calls back when the favourites were changed elsewhere, e.g. in another tab. */
    onChange(listener: () => void): void;
}
