import { describe, expect, it } from 'vitest';
import {
    NO_FILTER,
    type SkiAreaFilter,
    type SkiAreaListEntry,
    type SkiAreaOverview,
    countryOptions,
    criteriaCount,
    figureSteps,
    filterEntries,
    formatRange,
    histogram,
    isPresetActive,
    listPresets,
    sortEntries,
    toListEntry,
    togglePreset,
    withCountry,
    withFavourites,
    withRange,
    withSlopes,
    withSnowflakes,
    withoutCountry,
} from '@/domain/ski-areas/ski-area-list';

const entry = (name: string, overrides: Partial<SkiAreaOverview> = {}): SkiAreaListEntry =>
    toListEntry({ id: name, name, countryCode: 'AT', country: 'Austria', location: { lon: 11, lat: 47 }, ...overrides });

const runs = (runLengthKm: Record<string, number>, minElevationM?: number, maxElevationM?: number): Partial<SkiAreaOverview> => ({
    statistics: {
        runLengthKm,
        ...(minElevationM !== undefined && { minElevationM }),
        ...(maxElevationM !== undefined && { maxElevationM }),
    },
});

const names = (entries: readonly SkiAreaListEntry[]): string[] => entries.map(({ area }) => area.name);
const filter = (overrides: Partial<SkiAreaFilter>): SkiAreaFilter => ({ ...NO_FILTER, ...overrides });

const LECH = entry('Lech Zürs', { region: 'Vorarlberg', liftCount: 32, ...runs({ easy: 60, intermediate: 40, other: 9 }, 1400, 2400) });
const KITZ = entry('KitzSki', { region: 'Tyrol', liftCount: 57, ...runs({ easy: 50, intermediate: 80, advanced: 40 }, 800, 2000) });
const DAVOS = entry('Davos', { countryCode: 'CH', country: 'Switzerland', region: 'Grisons', liftCount: 25 });
const ALL = [LECH, KITZ, DAVOS];

describe('toListEntry', () => {
    it('sums the rated runs and derives the vertical drop', () => {
        expect(LECH.figures).toEqual({ runs: 100, lifts: 32, elevation: 2400, vertical: 1000 });
    });

    it('leaves out what is unknown; no rated runs and no lifts count as unknown', () => {
        expect(entry('a', { liftCount: 0, ...runs({ other: 3 }) }).figures).toEqual({});
        expect(entry('b').figures).toEqual({});
    });

    it('tells mostly easy and challenging slopes by their share of the length', () => {
        expect(LECH.slopes).toEqual(['easy']);
        expect(KITZ.slopes).toEqual(['challenging']);
        expect(DAVOS.slopes).toEqual([]);
    });
});

describe('filterEntries', () => {
    it('keeps everything without a filter', () => {
        expect(filterEntries(ALL, NO_FILTER)).toEqual(ALL);
    });

    it('finds every word in name or region, whatever case and accents', () => {
        expect(names(filterEntries(ALL, filter({ text: 'ZURS vorarl' })))).toEqual(['Lech Zürs']);
        expect(filterEntries(ALL, filter({ text: 'zurs tyrol' }))).toEqual([]);
    });

    it('finds the ski areas of any chosen country', () => {
        expect(names(filterEntries(ALL, filter({ countries: ['AT'] })))).toEqual(['Lech Zürs', 'KitzSki']);
        expect(names(filterEntries(ALL, filter({ countries: ['AT', 'CH'] })))).toEqual(['Lech Zürs', 'KitzSki', 'Davos']);
    });

    it('compares ranges with both ends included and drops unknown figures', () => {
        expect(names(filterEntries(ALL, filter({ ranges: { runs: { min: 100, max: 170 } } })))).toEqual(['Lech Zürs', 'KitzSki']);
        expect(names(filterEntries(ALL, filter({ ranges: { runs: { max: 150 } } })))).toEqual(['Lech Zürs']);
        expect(names(filterEntries(ALL, filter({ ranges: { lifts: { min: 30 }, elevation: { min: 2100 } } })))).toEqual(['Lech Zürs']);
    });

    it('filters by the character of the slopes', () => {
        expect(names(filterEntries(ALL, filter({ slopes: 'challenging' })))).toEqual(['KitzSki']);
    });

    it('finds the ski areas with at least so many snowflakes, never those without a rating (FR-SNOW-003)', () => {
        const rated = [entry('A', { snowReliability: { snowDaysPercent: 74 } }), entry('B', { snowReliability: { snowDaysPercent: 92 } })];
        const passing = (snowflakes: number): string[] => names(filterEntries([...rated, DAVOS], filter({ snowflakes })));
        expect(passing(1)).toEqual(['A', 'B']);
        expect(passing(3)).toEqual(['A', 'B']);
        expect(passing(4)).toEqual(['B']);
        expect(withSnowflakes(filter({ snowflakes: 4 }), undefined)).toEqual(NO_FILTER);
        expect(criteriaCount(withSnowflakes(NO_FILTER, 4))).toBe(1);
    });

    it('can leave out one criterion', () => {
        const strict = filter({ countries: ['AT'], ranges: { lifts: { min: 50 } } });
        expect(names(filterEntries(ALL, strict, 'lifts'))).toEqual(['Lech Zürs', 'KitzSki']);
        expect(names(filterEntries(ALL, strict, 'countries'))).toEqual(['KitzSki']);
    });
});

describe('sortEntries', () => {
    it('sorts by a figure, unknown ones last in both directions', () => {
        expect(names(sortEntries(ALL, { key: 'runs', descending: true }))).toEqual(['KitzSki', 'Lech Zürs', 'Davos']);
        expect(names(sortEntries(ALL, { key: 'runs', descending: false }))).toEqual(['Lech Zürs', 'KitzSki', 'Davos']);
    });

    it('sorts by name, also among equal figures', () => {
        expect(names(sortEntries(ALL, { key: 'name', descending: false }))).toEqual(['Davos', 'KitzSki', 'Lech Zürs']);
        expect(names(sortEntries(ALL, { key: 'name', descending: true }))).toEqual(['Lech Zürs', 'KitzSki', 'Davos']);
        const same = [entry('b', { liftCount: 2 }), entry('a', { liftCount: 2 })];
        expect(names(sortEntries(same, { key: 'lifts', descending: true }))).toEqual(['a', 'b']);
    });
});

describe('countries', () => {
    it('are counted under the other filters', () => {
        const chosen = filter({ countries: ['AT'], ranges: { lifts: { min: 30 } } });
        expect(countryOptions(ALL, NO_FILTER)).toEqual([
            { value: 'AT', name: 'Austria', count: 2 },
            { value: 'CH', name: 'Switzerland', count: 1 },
        ]);
        expect(countryOptions(ALL, chosen)).toEqual([{ value: 'AT', name: 'Austria', count: 2 }]);
    });

    it('finds a ski area across a border in each of its countries, and by the text in its regions', () => {
        const border = entry('Border', {
            region: 'Tyrol',
            otherPlaces: [
                { countryCode: 'AT', country: 'Austria', region: 'Salzburg' },
                { countryCode: 'CH', country: 'Switzerland', region: 'Grisons' },
            ],
        });
        const passes = (overrides: Partial<SkiAreaFilter>): boolean => filterEntries([border], filter(overrides)).length === 1;
        expect(passes({ countries: ['CH'] })).toBe(true);
        expect(passes({ countries: ['AT'] })).toBe(true);
        expect(passes({ countries: ['IT'] })).toBe(false);
        expect(passes({ text: 'grisons' })).toBe(true);
        expect(countryOptions([border], NO_FILTER).map(({ name, count }) => [name, count])).toEqual([
            ['Austria', 1],
            ['Switzerland', 1],
        ]);
    });

    it('are removed one by one', () => {
        const chosen = withCountry(withCountry(NO_FILTER, 'AT'), 'CH');
        expect(withoutCountry(chosen, 'AT')).toEqual(filter({ countries: ['CH'] }));
    });
});

describe('ranges', () => {
    it('drops a range without ends', () => {
        const limited = withRange(NO_FILTER, 'lifts', { min: 3 });
        expect(limited.ranges).toEqual({ lifts: { min: 3 } });
        expect(criteriaCount(limited)).toBe(1);
        expect(withRange(limited, 'lifts', {})).toEqual(NO_FILTER);
    });

    it('formats them in both unit systems', () => {
        expect(formatRange('runs', undefined, 'metric')).toBe('Any');
        expect(formatRange('runs', { min: 10, max: 50 }, 'metric')).toBe('10–50 km');
        expect(formatRange('elevation', { min: 2500 }, 'metric')).toBe('2,500+ m');
        expect(formatRange('lifts', { max: 5 }, 'metric')).toBe('Up to 5');
    });

    it('offers round values in both unit systems', () => {
        for (const step of figureSteps('elevation', 'imperial')) {
            expect(formatRange('elevation', { min: step }, 'imperial')).toMatch(/^(0|\d+,000)\+ ft$/);
        }
        expect(figureSteps('runs', 'imperial').map((min) => formatRange('runs', { min }, 'imperial'))).toContain('50+ mi');
    });

    it('counts the entries from step to step, the last one open', () => {
        expect(histogram(ALL, 'lifts', [0, 30, 50])).toEqual([1, 1, 1]);
        expect(histogram(ALL, 'runs', [0, 50])).toEqual([0, 2]);
    });
});

describe('presets', () => {
    it.each(['metric', 'imperial'] as const)('are applied and taken back, keeping text and countries (%s)', (units) => {
        const start = filter({ text: 'a', countries: ['AT'], ranges: { vertical: { min: 5 } } });
        for (const preset of listPresets(units)) {
            const applied = togglePreset(start, preset);
            expect(applied).toEqual({ text: 'a', countries: ['AT'], ...preset.filter });
            expect(isPresetActive(applied, preset)).toBe(true);
            expect(togglePreset(applied, preset)).toEqual(filter({ text: 'a', countries: ['AT'] }));
        }
    });

    it('lie on the steps of the sliders, so the handles show them exactly', () => {
        for (const units of ['metric', 'imperial'] as const) {
            for (const { filter: preset } of listPresets(units)) {
                for (const [figure, range] of Object.entries(preset.ranges)) {
                    const steps = figureSteps(figure as 'runs', units);
                    for (const end of Object.values(range)) expect(steps).toContain(end);
                }
            }
        }
    });

    it('filters by the favourites, whatever else is chosen (FR-FAV-003)', () => {
        const area = { id: 'a', name: 'A', countryCode: 'AT', country: 'Austria', location: { lon: 0, lat: 0 } };
        const entries = [toListEntry(area), toListEntry({ ...area, id: 'b' }, true)];
        const only = withFavourites(NO_FILTER, true);

        expect(filterEntries(entries, only).map((entry) => entry.area.id)).toEqual(['b']);
        expect(criteriaCount(only)).toBe(1);
        expect(withFavourites(only, false)).toEqual(NO_FILTER);
        expect(withSlopes(only, 'easy').favourites).toBe(true);
        expect(togglePreset(only, listPresets('metric')[0]!).favourites).toBe(true);
    });
});
