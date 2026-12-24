import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

/** `localStorage` key of the recently shown ski areas. */
export const RECENT_SKI_AREAS_KEY = 'slopescape.recentSkiAreas';
/** How many ski areas are kept: the 5 the search lists, plus the shown one it leaves out. */
export const MAX_RECENT_SKI_AREAS = 6;

export type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Keeps the recently shown ski areas in the browser storage (FR-SEARCH-011), most recent first, with
 * what the search lists (name, location), so they show without a request. Missing, blocked or corrupted storage means
 * there is just nothing remembered; malformed entries are skipped.
 */
export class LocalStorageRecentSkiAreaStore implements RecentSkiAreaStore {
    constructor(
        private readonly storage: RecentStorage | undefined,
        private readonly limit = MAX_RECENT_SKI_AREAS
    ) {}

    load(): SkiArea[] {
        try {
            const raw = this.storage?.getItem(RECENT_SKI_AREAS_KEY);
            const value: unknown = raw ? JSON.parse(raw) : [];
            return Array.isArray(value) ? value.filter(isSkiArea).slice(0, this.limit) : [];
        } catch {
            return [];
        }
    }

    add(area: SkiArea): void {
        this.write([area, ...this.load().filter((other) => other.id !== area.id)].slice(0, this.limit));
    }

    remove(id: string): void {
        this.write(this.load().filter((area) => area.id !== id));
    }

    private write(areas: SkiArea[]): void {
        try {
            this.storage?.setItem(RECENT_SKI_AREAS_KEY, JSON.stringify(areas));
        } catch {
            // quota exceeded or storage blocked: the ski areas are just not remembered
        }
    }
}

function isSkiArea(value: unknown): value is SkiArea {
    if (typeof value !== 'object' || value === null) return false;
    const area = value as Record<string, unknown>;
    const bbox = area['bbox'] as Record<string, unknown> | null | undefined;
    const optionalString = (key: string): boolean => area[key] === undefined || typeof area[key] === 'string';
    return (
        ['id', 'name', 'countryCode', 'country'].every((key) => typeof area[key] === 'string') &&
        optionalString('region') &&
        optionalString('locality') &&
        (area['otherPlaces'] === undefined || (Array.isArray(area['otherPlaces']) && area['otherPlaces'].every(isPlace))) &&
        Array.isArray(area['activities']) &&
        typeof area['isExcerpt'] === 'boolean' &&
        typeof bbox === 'object' &&
        bbox !== null &&
        ['minLon', 'minLat', 'maxLon', 'maxLat'].every((key) => typeof bbox[key] === 'number')
    );
}

function isPlace(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false;
    const { country, region } = value as Record<string, unknown>;
    return typeof country === 'string' && (region === undefined || typeof region === 'string');
}
