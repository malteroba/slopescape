import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';

/** True if a stored value has the ID, the name and the location of a ski area, as every list of ski areas shows them. */
export function isStoredSkiArea(value: unknown): value is FavouriteSkiArea {
    if (typeof value !== 'object' || value === null) return false;
    const area = value as Record<string, unknown>;
    return (
        ['id', 'name', 'countryCode', 'country'].every((key) => typeof area[key] === 'string') &&
        ['region', 'locality'].every((key) => area[key] === undefined || typeof area[key] === 'string') &&
        (area['otherPlaces'] === undefined || (Array.isArray(area['otherPlaces']) && area['otherPlaces'].every(isPlace)))
    );
}

function isPlace(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false;
    const { country, region } = value as Record<string, unknown>;
    return typeof country === 'string' && (region === undefined || typeof region === 'string');
}
