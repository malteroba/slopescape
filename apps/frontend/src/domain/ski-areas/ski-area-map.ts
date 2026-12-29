import type { BBox, GeoPoint } from '@/domain/shared/geo';
import type { SkiAreaListEntry, SkiAreaListQuery } from './ski-area-list';

/** What the map of ski areas shows first (FR-SEARCH-017): the Alps. */
export const FIRST_MAP_EXTENT: BBox = { minLon: 5.5, minLat: 45, maxLon: 14.5, maxLat: 48 };

/** From this run length on, a ski area gets a large dot. */
const LARGE_AREA_KM = 20;

export const isLargeArea = ({ figures }: SkiAreaListEntry): boolean => (figures.runs ?? 0) >= LARGE_AREA_KM;

/** The smallest extent with all points, `undefined` without any. */
export function extentOf(points: readonly GeoPoint[]): BBox | undefined {
    if (points.length === 0) return undefined;
    const extent = { minLon: Infinity, minLat: Infinity, maxLon: -Infinity, maxLat: -Infinity };
    for (const { lon, lat } of points) {
        extent.minLon = Math.min(extent.minLon, lon);
        extent.minLat = Math.min(extent.minLat, lat);
        extent.maxLon = Math.max(extent.maxLon, lon);
        extent.maxLat = Math.max(extent.maxLat, lat);
    }
    return extent;
}

const countriesOf = ({ filter }: SkiAreaListQuery): string => filter.countries.join();

/**
 * True if the map should move to the results: another country or only the favourites were chosen, or none of the results is in the
 * shown part. Otherwise the map stays where the user has put it.
 */
export const shouldFitResults = (query: SkiAreaListQuery, previous: SkiAreaListQuery | undefined, anyVisible: boolean): boolean =>
    (query.filter.favourites && !previous?.filter.favourites) ||
    (query.filter.countries.length > 0 && (previous === undefined || countriesOf(query) !== countriesOf(previous))) ||
    !anyVisible;

/** As many ski areas get a name even if they are small, e.g. after zooming in. */
const MIN_NAMED = 15;

/**
 * The ski areas worth a name, of those in the shown part (the largest first), in the order they get one: all favourites
 * (FR-FAV-007), then all large ones, or at least some.
 */
export const areasToName = (entries: readonly SkiAreaListEntry[]): SkiAreaListEntry[] => [
    ...entries.filter(({ isFavourite }) => isFavourite),
    ...entries.filter(
        (entry, index) => !entry.isFavourite && entry.figures.runs !== undefined && (index < MIN_NAMED || isLargeArea(entry))
    ),
];

/** Size of the dots: smaller while a whole mountain range is in view, so they do not run into each other. */
export const dotScale = (zoom: number): number => (zoom < 6 ? 0.65 : zoom < 7 ? 0.8 : 1);

/** Position on the screen in pixels. */
export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
}

/** A name that wants a place centred on `x` and above `y`. */
export interface LabelCandidate extends ScreenPoint {
    readonly width: number;
    readonly height: number;
}

/** Free space around each label. */
const LABEL_MARGIN = 8;

/** The candidates that fit without covering each other; the first ones win. */
export function placeLabels<T extends LabelCandidate>(candidates: readonly T[]): T[] {
    const placed: T[] = [];
    for (const candidate of candidates) {
        const isFree = placed.every(
            (other) =>
                Math.abs(other.x - candidate.x) >= (other.width + candidate.width) / 2 + LABEL_MARGIN ||
                // boxes above their points
                candidate.y - candidate.height >= other.y + LABEL_MARGIN ||
                other.y - other.height >= candidate.y + LABEL_MARGIN
        );
        if (isFree) placed.push(candidate);
    }
    return placed;
}

/** The points in the part of this size that has the most of them: all if they fit. */
export function densestPart<T extends ScreenPoint>(points: readonly T[], width: number, height: number): readonly T[] {
    return densestRange(
        densestRange(points, ({ x }) => x, width),
        ({ y }) => y,
        height
    );
}

function densestRange<T>(points: readonly T[], valueOf: (point: T) => number, length: number): readonly T[] {
    const sorted = [...points].sort((a, b) => valueOf(a) - valueOf(b));
    let best = { start: 0, end: 0 };
    let start = 0;
    for (let end = 1; end <= sorted.length; end++) {
        while (valueOf(sorted[end - 1]!) - valueOf(sorted[start]!) > length) start++;
        if (end - start > best.end - best.start) best = { start, end };
    }
    return sorted.slice(best.start, best.end);
}

/** The point nearest to `position`, at most `maxDistance` away. */
export function nearestPoint<T extends ScreenPoint>(points: Iterable<T>, position: ScreenPoint, maxDistance: number): T | undefined {
    let nearest: T | undefined;
    let best = maxDistance;
    for (const point of points) {
        const distance = Math.hypot(point.x - position.x, point.y - position.y);
        if (distance <= best) {
            nearest = point;
            best = distance;
        }
    }
    return nearest;
}
