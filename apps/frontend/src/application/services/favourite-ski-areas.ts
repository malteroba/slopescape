import type { FavouriteSkiAreaStore } from '@/application/ports/favourite-ski-area-store';
import { type FavouriteSkiArea, sortFavourites, toFavourite } from '@/domain/ski-areas/favourites';

/** The user's favourite ski areas (FR-FAV-001), shared by the card, the search, the menu and the list of ski areas. */
export class FavouriteSkiAreas {
    private areas: ReadonlyMap<string, FavouriteSkiArea>;
    private readonly listeners: (() => void)[] = [];

    constructor(private readonly store: FavouriteSkiAreaStore) {
        this.areas = byId(store.load());
        store.onChange(() => this.set(byId(store.load())));
    }

    /** By name. */
    list(): FavouriteSkiArea[] {
        return sortFavourites([...this.areas.values()]);
    }

    get isEmpty(): boolean {
        return this.areas.size === 0;
    }

    has(id: string): boolean {
        return this.areas.has(id);
    }

    /** Adds the ski area to the favourites, or removes it. */
    toggle(area: FavouriteSkiArea): void {
        const areas = new Map(this.areas);
        if (!areas.delete(area.id)) areas.set(area.id, toFavourite(area));
        this.store.save([...areas.values()]);
        this.set(areas);
    }

    onChange(listener: () => void): void {
        this.listeners.push(listener);
    }

    private set(areas: ReadonlyMap<string, FavouriteSkiArea>): void {
        this.areas = areas;
        for (const listener of this.listeners) listener();
    }
}

const byId = (areas: readonly FavouriteSkiArea[]): Map<string, FavouriteSkiArea> => new Map(areas.map((area) => [area.id, area]));
