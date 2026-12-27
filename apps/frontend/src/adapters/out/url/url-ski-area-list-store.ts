import type { UrlWindow } from '@/adapters/out/url/url-param';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import {
    DEFAULT_SORT,
    DEFAULT_TAB,
    type FigureRange,
    LIST_FIGURES,
    LIST_TABS,
    type ListFigure,
    type ListSort,
    SLOPE_CHARACTERS,
    SORT_KEYS,
    type SkiAreaListQuery,
} from '@/domain/ski-areas/ski-area-list';

/** `?view=ski-areas` shows the list of ski areas (FR-SEARCH-015). */
export const VIEW_PARAM = 'view';
export const LIST_VIEW = 'ski-areas';

// `runs` is taken by the shown run categories (FR-FEAT-013)
const RANGE_PARAMS: Readonly<Record<ListFigure, string>> = {
    runs: 'runLength',
    lifts: 'lifts',
    elevation: 'highest',
    vertical: 'vertical',
};
const TEXT_PARAM = 'q';
const COUNTRY_PARAM = 'country';
/** A former filter: ignored, but still removed from the URL of older links. */
const FORMER_REGION_PARAM = 'region';
const SLOPES_PARAM = 'slopes';
const SNOW_PARAM = 'snow';
const FAVOURITES_PARAM = 'favourites';
const SORT_PARAM = 'sort';
const TAB_PARAM = 'tab';

/** The parameters of the tab, the filters and the sorting. */
export const LIST_PARAMS: readonly string[] = [
    TEXT_PARAM,
    COUNTRY_PARAM,
    FORMER_REGION_PARAM,
    ...Object.values(RANGE_PARAMS),
    SLOPES_PARAM,
    SNOW_PARAM,
    FAVOURITES_PARAM,
    SORT_PARAM,
    TAB_PARAM,
];

/**
 * Keeps tab, filters and sorting of the list in the URL (FR-SEARCH-016), in km and metres whatever the units:
 * `?tab=map&country=AT,CH&runLength=50..&lifts=..20&slopes=easy&snow=4&favourites=1&sort=-runs`. Defaults are left out, invalid values
 * ignored. Changes replace the history entry.
 */
export class UrlSkiAreaListStore implements SkiAreaListStore {
    constructor(private readonly window: UrlWindow) {}

    load(): SkiAreaListQuery {
        return readListQuery(new URL(this.window.location.href).searchParams);
    }

    save(query: SkiAreaListQuery): void {
        const url = new URL(this.window.location.href);
        writeListQuery(url.searchParams, query);
        if (url.href !== this.window.location.href) this.window.history.replaceState(this.window.history.state, '', url);
    }
}

/** Missing and invalid parameters give the defaults. */
export function readListQuery(params: URLSearchParams): SkiAreaListQuery {
    const countries = [...new Set((params.get(COUNTRY_PARAM) ?? '').split(',').filter((code) => /^[A-Z]{2}$/.test(code)))];
    const slopes = SLOPE_CHARACTERS.find((character) => character === params.get(SLOPES_PARAM));
    const snowflakes = /^[1-5]$/.test(params.get(SNOW_PARAM) ?? '') ? Number(params.get(SNOW_PARAM)) : undefined;
    const ranges: Partial<Record<ListFigure, FigureRange>> = {};
    for (const figure of LIST_FIGURES) {
        const range = parseRange(params.get(RANGE_PARAMS[figure]));
        if (range) ranges[figure] = range;
    }
    return {
        filter: {
            text: params.get(TEXT_PARAM) ?? '',
            countries,
            ranges,
            ...(slopes && { slopes }),
            ...(snowflakes !== undefined && { snowflakes }),
            ...(params.get(FAVOURITES_PARAM) === '1' && { favourites: true }),
        },
        tab: LIST_TABS.find((tab) => tab === params.get(TAB_PARAM)) ?? DEFAULT_TAB,
        sort: parseSort(params.get(SORT_PARAM)),
    };
}

/** Replaces the parameters of the list, without the defaults; the other parameters are kept. */
export function writeListQuery(params: URLSearchParams, { tab, filter, sort }: SkiAreaListQuery): void {
    for (const param of LIST_PARAMS) params.delete(param);
    if (tab !== DEFAULT_TAB) params.set(TAB_PARAM, tab);
    if (filter.text.trim() !== '') params.set(TEXT_PARAM, filter.text.trim());
    if (filter.countries.length > 0) params.set(COUNTRY_PARAM, filter.countries.join(','));
    for (const figure of LIST_FIGURES) {
        const range = filter.ranges[figure];
        if (range) params.set(RANGE_PARAMS[figure], `${range.min ?? ''}..${range.max ?? ''}`);
    }
    if (filter.slopes) params.set(SLOPES_PARAM, filter.slopes);
    if (filter.snowflakes !== undefined) params.set(SNOW_PARAM, String(filter.snowflakes));
    if (filter.favourites) params.set(FAVOURITES_PARAM, '1');
    if (sort.key !== DEFAULT_SORT.key || sort.descending !== DEFAULT_SORT.descending) params.set(SORT_PARAM, formatSort(sort));
}

function parseRange(value: string | null): FigureRange | undefined {
    const match = /^(\d+(?:\.\d+)?)?\.\.(\d+(?:\.\d+)?)?$/.exec(value ?? '');
    if (!match) return undefined;
    const [min, max] = [match[1], match[2]].map((end) => (end === undefined ? undefined : Number(end)));
    if (min === undefined && max === undefined) return undefined;
    if (min !== undefined && max !== undefined && min > max) return undefined;
    return { ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
}

/** `name`, or `-name` for the descending order. */
const formatSort = ({ key, descending }: ListSort): string => `${descending ? '-' : ''}${key}`;

function parseSort(value: string | null): ListSort {
    const key = SORT_KEYS.find((candidate) => candidate === value?.replace(/^-/, ''));
    return key ? { key, descending: value!.startsWith('-') } : DEFAULT_SORT;
}
