import type { FavouriteSkiAreaStore } from '@/application/ports/favourite-ski-area-store';
import { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';

/** Favourites in memory; `changeElsewhere` stands for another tab. */
export class FakeFavouriteStore implements FavouriteSkiAreaStore {
    private listener: () => void = () => undefined;

    constructor(public stored: readonly FavouriteSkiArea[] = []) {}

    load(): FavouriteSkiArea[] {
        return [...this.stored];
    }

    save(favourites: readonly FavouriteSkiArea[]): void {
        this.stored = favourites;
    }

    onChange(listener: () => void): void {
        this.listener = listener;
    }

    changeElsewhere(stored: readonly FavouriteSkiArea[]): void {
        this.stored = stored;
        this.listener();
    }
}

export const fakeFavourites = (...stored: FavouriteSkiArea[]): FavouriteSkiAreas => new FavouriteSkiAreas(new FakeFavouriteStore(stored));
