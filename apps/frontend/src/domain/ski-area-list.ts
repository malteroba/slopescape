import type { GeoPoint } from './geo';
import { type SkiArea, skiAreaPlaces } from './ski-area';
import { UNRATED_RUNS } from './ski-area-figures';
import { type UnitSystem, formatLength } from './units';

/** What the list and the map know of a ski area (FR-SEARCH-015, FR-SEARCH-017). */
export interface SkiAreaOverview extends Pick<
    SkiArea,
    'id' | 'name' | 'countryCode' | 'country' | 'region' | 'locality' | 'otherPlaces' | 'runConvention' | 'liftCount' | 'statistics'
> {
    /** Centre of its lifts. */
    readonly location: GeoPoint;
}

/** Figures to filter and sort by: length of the rated runs (km), lifts, highest point (m) and vertical drop (m). */
export const LIST_FIGURES = ['runs', 'lifts', 'elevation', 'vertical'] as const;
export type ListFigure = (typeof LIST_FIGURES)[number];

/** In the order of the columns: the figures drawn as bars side by side, the plain numbers last. */
export const SORT_KEYS = ['name', 'runs', 'elevation', 'vertical', 'lifts'] as const satisfies readonly ('name' | ListFigure)[];
export type SortKey = (typeof SORT_KEYS)[number];

export interface ListSort {
    readonly key: SortKey;
    readonly descending: boolean;
}

/** Both ends included; a missing one is open. */
export interface FigureRange {
    readonly min?: number;
    readonly max?: number;
}

/** The character of the slopes: most of the runs are easy, or many of them are difficult. */
export const SLOPE_CHARACTERS = ['easy', 'challenging'] as const;
export type SlopeCharacter = (typeof SLOPE_CHARACTERS)[number];

export interface SkiAreaFilter {
    readonly text: string;
    /** ISO 3166-1 alpha-2; none: all. */
    readonly countries: readonly string[];
    /** `regionKey`s within the countries; a country without a chosen region counts as a whole. */
    readonly regions: readonly string[];
    readonly ranges: Readonly<Partial<Record<ListFigure, FigureRange>>>;
    readonly slopes?: SlopeCharacter;
}

/** The results as a list or as pins on a map (FR-SEARCH-017). */
export const LIST_TABS = ['list', 'map'] as const;
export type ListTab = (typeof LIST_TABS)[number];
export const DEFAULT_TAB: ListTab = 'list';

export interface SkiAreaListQuery {
    readonly tab: ListTab;
    readonly filter: SkiAreaFilter;
    readonly sort: ListSort;
}

export const NO_FILTER: SkiAreaFilter = { text: '', countries: [], regions: [], ranges: {} };
export const DEFAULT_SORT: ListSort = { key: 'runs', descending: true };

/** Names start with A, figures with the largest. */
export const defaultDirection = (key: SortKey): ListSort => ({ key, descending: key !== 'name' });

/** A ski area with what the filters compare; figures only as far as known. */
export interface SkiAreaListEntry {
    readonly area: SkiAreaOverview;
    readonly text: string;
    readonly figures: Readonly<Partial<Record<ListFigure, number>>>;
    readonly slopes: readonly SlopeCharacter[];
}

const EASY = ['novice', 'easy'];
const DIFFICULT = ['advanced', 'expert', 'freeride', 'extreme'];
/** Shares of the run length from which the slopes count as easy or challenging. */
const EASY_SHARE = 0.6;
const DIFFICULT_SHARE = 0.2;

export function toListEntry(area: SkiAreaOverview): SkiAreaListEntry {
    const lengths = Object.entries(area.statistics?.runLengthKm ?? {}).filter(([difficulty]) => difficulty !== UNRATED_RUNS);
    const sumOf = (difficulties?: readonly string[]): number =>
        lengths.reduce((sum, [difficulty, km]) => (!difficulties || difficulties.includes(difficulty) ? sum + km : sum), 0);
    const runs = sumOf();
    const { minElevationM: min, maxElevationM: max } = area.statistics ?? {};
    return {
        area,
        text: searchText([area.name, area.locality, ...skiAreaPlaces(area).map(({ region }) => region)].filter(Boolean).join(' ')),
        figures: {
            // no rated runs or no lifts mean missing data in OpenSkiData, not a ski area without them
            ...(runs > 0 && { runs }),
            ...(area.liftCount && { lifts: area.liftCount }),
            ...(max !== undefined && { elevation: max }),
            ...(min !== undefined && max !== undefined && { vertical: max - min }),
        },
        slopes:
            runs > 0
                ? [
                      ...(sumOf(EASY) >= EASY_SHARE * runs ? (['easy'] as const) : []),
                      ...(sumOf(DIFFICULT) >= DIFFICULT_SHARE * runs ? (['challenging'] as const) : []),
                  ]
                : [],
    };
}

/** Lower case without accents and punctuation. */
const searchText = (text: string): string =>
    text
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

/** Identifies a region by its country: the same name can occur in several. */
export const regionKey = (countryCode: string, region: string): string => `${countryCode}:${region}`;
export const regionName = (key: string): string => key.slice(key.indexOf(':') + 1);
const countryOf = (key: string): string => key.slice(0, key.indexOf(':'));

/** The entries passing the filter; `except` leaves out one criterion, to count what its other values would give. */
export function filterEntries(
    entries: readonly SkiAreaListEntry[],
    filter: SkiAreaFilter,
    except?: ListFigure | 'places'
): SkiAreaListEntry[] {
    const words = searchText(filter.text)
        .split(' ')
        .filter((word) => word !== '');
    const ranges = LIST_FIGURES.flatMap((figure) => {
        const range = filter.ranges[figure];
        return range && figure !== except ? [{ figure, min: range.min ?? -Infinity, max: range.max ?? Infinity }] : [];
    });
    const inPlaces = placeFilter(except === 'places' ? NO_FILTER : filter);
    return entries.filter(
        (entry) =>
            words.every((word) => entry.text.includes(word)) &&
            inPlaces(entry.area) &&
            (filter.slopes === undefined || entry.slopes.includes(filter.slopes)) &&
            ranges.every(({ figure, min, max }) => {
                const value = entry.figures[figure];
                return value !== undefined && value >= min && value <= max;
            })
    );
}

function placeFilter({ countries, regions }: SkiAreaFilter): (area: SkiAreaOverview) => boolean {
    if (countries.length === 0) return () => true;
    const narrowed = new Set(regions.map(countryOf));
    // across a border, one of the places is enough
    return (area) =>
        skiAreaPlaces(area).some(
            ({ countryCode, region }) =>
                countries.includes(countryCode) &&
                (!narrowed.has(countryCode) || (region !== undefined && regions.includes(regionKey(countryCode, region))))
        );
}

const byName = new Intl.Collator('en');

/** Unknown figures come last in both directions, equal ones by name. */
export function sortEntries(entries: readonly SkiAreaListEntry[], { key, descending }: ListSort): SkiAreaListEntry[] {
    const direction = descending ? -1 : 1;
    const compareNames = (a: SkiAreaListEntry, b: SkiAreaListEntry): number => byName.compare(a.area.name, b.area.name);
    if (key === 'name') return entries.toSorted((a, b) => direction * compareNames(a, b));
    return entries.toSorted((a, b) => {
        const [x, y] = [a.figures[key], b.figures[key]];
        if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || compareNames(a, b);
        return direction * (x - y) || compareNames(a, b);
    });
}

/** A country or region to filter by, with the number of ski areas passing the other filters. */
export interface PlaceOption {
    readonly value: string;
    readonly name: string;
    readonly count: number;
}

export function countryOptions(entries: readonly SkiAreaListEntry[], filter: SkiAreaFilter): PlaceOption[] {
    return placeOptions(
        filterEntries(entries, filter, 'places').flatMap(({ area }) => {
            // several regions of one country count once
            const countries = new Map(skiAreaPlaces(area).map(({ countryCode, country }) => [countryCode, country]));
            return [...countries].map(([value, name]) => ({ value, name }));
        })
    );
}

/** The regions of the chosen countries. */
export function regionOptions(entries: readonly SkiAreaListEntry[], filter: SkiAreaFilter): PlaceOption[] {
    return placeOptions(
        filterEntries(entries, filter, 'places').flatMap(({ area }) =>
            skiAreaPlaces(area).flatMap(({ countryCode, region }) =>
                region !== undefined && filter.countries.includes(countryCode)
                    ? [{ value: regionKey(countryCode, region), name: region }]
                    : []
            )
        )
    );
}

function placeOptions(places: readonly { value: string; name: string }[]): PlaceOption[] {
    const options = new Map<string, { value: string; name: string; count: number }>();
    for (const place of places) {
        const option = options.get(place.value);
        if (option) option.count++;
        else options.set(place.value, { ...place, count: 1 });
    }
    return [...options.values()].sort((a, b) => byName.compare(a.name, b.name));
}

/** The filter with another character of the slopes, `undefined` for all. */
export function withSlopes({ text, countries, regions, ranges }: SkiAreaFilter, slopes: SlopeCharacter | undefined): SkiAreaFilter {
    return { text, countries, regions, ranges, ...(slopes && { slopes }) };
}

/** Adds a country to the filter. */
export const withCountry = (filter: SkiAreaFilter, countryCode: string): SkiAreaFilter =>
    filter.countries.includes(countryCode) ? filter : { ...filter, countries: [...filter.countries, countryCode] };

/** Removes a country with its regions from the filter. */
export const withoutCountry = (filter: SkiAreaFilter, countryCode: string): SkiAreaFilter => ({
    ...filter,
    countries: filter.countries.filter((code) => code !== countryCode),
    regions: filter.regions.filter((key) => countryOf(key) !== countryCode),
});

const KM_PER_MILE = 1.609344;
const M_PER_FOOT = 0.3048;

const STEPS: Readonly<Record<UnitSystem, Readonly<Record<ListFigure, readonly number[]>>>> = {
    metric: {
        runs: [0, 1, 2, 5, 10, 20, 30, 50, 75, 100, 150, 200],
        lifts: [0, 2, 3, 5, 8, 12, 20, 30, 50, 80],
        elevation: [0, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3250],
        vertical: [0, 100, 200, 300, 400, 600, 800, 1000, 1250, 1500, 2000],
    },
    imperial: {
        runs: [0, 1, 2, 5, 10, 15, 25, 50, 75, 100, 125],
        lifts: [0, 2, 3, 5, 8, 12, 20, 30, 50, 80],
        elevation: [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10_000, 11_000],
        vertical: [0, 250, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6500],
    },
};

/** Size of the shown unit in the unit of the figures. */
function unitSize(figure: ListFigure, units: UnitSystem): number {
    if (units === 'metric' || figure === 'lifts') return 1;
    return figure === 'runs' ? KM_PER_MILE : M_PER_FOOT;
}

const UNIT_NAMES: Readonly<Record<UnitSystem, Readonly<Record<ListFigure, string>>>> = {
    metric: { runs: ' km', lifts: '', elevation: ' m', vertical: ' m' },
    imperial: { runs: ' mi', lifts: '', elevation: ' ft', vertical: ' ft' },
};

/** The values a slider offers, round numbers in the shown units, given in the unit of the figures; the first is "no limit". */
export const figureSteps = (figure: ListFigure, units: UnitSystem): number[] =>
    // one decimal is exact for feet and precise enough for miles; it keeps the links short
    STEPS[units][figure].map((step) => Math.round(step * unitSize(figure, units) * 10) / 10);

/** A run length on the map, as short as possible: `238 km`, below 10 km with a decimal. */
export function formatMapLength(km: number, units: UnitSystem): string {
    const value = km / unitSize('runs', units);
    return value < 10 ? formatLength(km * 1000, units) : `${Math.round(value).toLocaleString('en-GB')}${UNIT_NAMES[units].runs}`;
}

/** `Any`, `10–50 km`, `100+ km` or `Up to 5 km`. */
export function formatRange(figure: ListFigure, range: FigureRange | undefined, units: UnitSystem): string {
    const value = (figureValue: number): string => Math.round(figureValue / unitSize(figure, units)).toLocaleString('en-GB');
    const unit = UNIT_NAMES[units][figure];
    if (range?.min !== undefined && range.max !== undefined) return `${value(range.min)}–${value(range.max)}${unit}`;
    if (range?.min !== undefined) return `${value(range.min)}+${unit}`;
    return range?.max !== undefined ? `Up to ${value(range.max)}${unit}` : 'Any';
}

/** How many entries lie from each step to the next one (the last: and above); unknown figures are not counted. */
export function histogram(entries: readonly SkiAreaListEntry[], figure: ListFigure, steps: readonly number[]): number[] {
    const counts = steps.map(() => 0);
    for (const { figures } of entries) {
        const value = figures[figure];
        if (value !== undefined)
            counts[
                Math.max(
                    0,
                    steps.findLastIndex((step) => step <= value)
                )
            ]!++;
    }
    return counts;
}

/** A ready-made filter; it sets the ranges and the slopes and keeps the text and the places. */
export interface ListPreset {
    readonly label: string;
    readonly filter: Pick<SkiAreaFilter, 'ranges' | 'slopes'>;
}

export function listPresets(units: UnitSystem): ListPreset[] {
    const metric = units === 'metric';
    const inUnits = (figure: ListFigure, value: number): number => Math.round(value * unitSize(figure, units) * 10) / 10;
    const large = { min: inUnits('runs', metric ? 100 : 50) };
    const high = { min: inUnits('elevation', metric ? 2500 : 8000) };
    const several = { min: inUnits('runs', metric ? 5 : 2) };
    return [
        { label: `Large, ${formatRange('runs', large, units)}`, filter: { ranges: { runs: large } } },
        { label: `High, ${formatRange('elevation', high, units)}`, filter: { ranges: { elevation: high } } },
        { label: 'For beginners', filter: { slopes: 'easy', ranges: { runs: several } } },
        { label: 'For experts', filter: { slopes: 'challenging', ranges: { runs: several } } },
        {
            label: 'Small and local',
            filter: { ranges: { runs: { max: inUnits('runs', metric ? 10 : 5) }, lifts: { max: 5 } } },
        },
    ];
}

/** The filter with the preset applied, or without its ranges and slopes if it is applied already. */
export function togglePreset(filter: SkiAreaFilter, preset: ListPreset): SkiAreaFilter {
    const { text, countries, regions } = filter;
    return { text, countries, regions, ...(isPresetActive(filter, preset) ? { ranges: {} } : preset.filter) };
}

export const isPresetActive = (filter: SkiAreaFilter, { filter: preset }: ListPreset): boolean =>
    filter.slopes === preset.slopes && LIST_FIGURES.every((figure) => sameRange(filter.ranges[figure], preset.ranges[figure]));

const sameRange = (a: FigureRange | undefined, b: FigureRange | undefined): boolean => a?.min === b?.min && a?.max === b?.max;

/** The filter with another range; one without ends removes it. */
export function withRange(filter: SkiAreaFilter, figure: ListFigure, range: FigureRange): SkiAreaFilter {
    const ranges = { ...filter.ranges, [figure]: range };
    if (range.min === undefined && range.max === undefined) delete ranges[figure];
    return { ...filter, ranges };
}

/** Number of criteria set in the filter panel (the text has its own field). */
export const criteriaCount = (filter: SkiAreaFilter): number =>
    filter.countries.length + filter.regions.length + Object.keys(filter.ranges).length + (filter.slopes ? 1 : 0);

export const sameQuery = (a: SkiAreaListQuery, b: SkiAreaListQuery): boolean =>
    a.tab === b.tab &&
    a.sort.key === b.sort.key &&
    a.sort.descending === b.sort.descending &&
    a.filter.text === b.filter.text &&
    a.filter.slopes === b.filter.slopes &&
    a.filter.countries.join() === b.filter.countries.join() &&
    a.filter.regions.join() === b.filter.regions.join() &&
    LIST_FIGURES.every((figure) => sameRange(a.filter.ranges[figure], b.filter.ranges[figure]));
