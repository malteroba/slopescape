import { describe, expect, it } from 'vitest';
import {
    type StoredSnowMeasurement,
    latestCollectionTime,
    measuringDay,
    mountainAndValley,
    selectSnowMeasurements,
    snowCollectionArea,
    snowStationBox,
    startOfWinters,
} from '@/domain/snow-depth';
import { NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

// lifts around 9.85, 47.25
const AREA = skiArea({ name: 'Damüls', statistics: { runLengthKm: {}, minElevationM: 700, maxElevationM: 2000 }, runElevationM: 1500 });
const at = (km: number): { lon: number; lat: number } => ({ lon: 9.85, lat: 47.25 + km / 111.2 });

const stored = (overrides: Parameters<typeof measurement>[0] = {}, seasonDays = 54): StoredSnowMeasurement => ({
    ...measurement(overrides),
    seasonDays,
});

const select = (...candidates: Parameters<typeof measurement>[0][]): string[] =>
    selectSnowMeasurements(
        AREA,
        candidates.map((each) => stored(each)),
        NOW
    ).map(({ station }) => station);

describe('selectSnowMeasurements (FR-WEATHER-002)', () => {
    it('takes the station on the mountain that is the best in distance and height, and the nearest in the valley', () => {
        expect(
            select(
                { station: 'summit', elevationM: 2050, location: at(0) },
                { station: 'runs', elevationM: 1550, location: at(3) },
                { station: 'runs but far', elevationM: 1500, location: at(9) },
                { station: 'valley', elevationM: 800, location: at(6) },
                { station: 'village', elevationM: 900, location: at(5) }
            )
        ).toEqual(['runs', 'village']);
    });

    it('takes a station that measured through the season before a better one with single days', () => {
        const [found] = selectSnowMeasurements(
            AREA,
            // 54 days since the first of November
            [stored({ station: 'new', elevationM: 1500 }, 26), stored({ station: 'regular', elevationM: 1800 }, 27)],
            NOW
        );
        expect(found!.station).toBe('regular');
    });

    it('takes only the best one if none is on the mountain', () => {
        expect(select({ station: 'low', elevationM: 800 }, { station: 'higher', elevationM: 1100, location: at(3) })).toEqual(['higher']);
    });

    it('leaves out a station in the valley that is hardly lower', () => {
        expect(select({ station: 'runs', elevationM: 1450 }, { station: 'low', elevationM: 1310 })).toEqual(['runs']);
    });

    it('gives the distance from the lifts', () => {
        const [found] = selectSnowMeasurements(AREA, [stored({ location: at(4) })], NOW);
        expect(found!.distanceKm).toBeCloseTo(4, 1);
    });

    it('takes a station farther away at the height of the runs if there is none on the mountain itself or only one far above', () => {
        const village = { station: 'village', elevationM: 800, location: at(6) };
        const lift = { station: 'lift', elevationM: 1950, location: at(1) };
        const summit = { station: 'summit', elevationM: 2050, location: at(1) };
        const next = { station: 'next valley', elevationM: 1300, location: at(20) };
        expect(select(village, next)).toEqual(['next valley', 'village']);
        expect(select(village, summit, next)).toEqual(['next valley', 'village']);
        expect(select(village, lift, next)).toEqual(['lift', 'village']);
        expect(select(village, summit)).toEqual(['summit', 'village']);
        // the nearest village is that of another valley
        expect(select({ ...village, location: at(20) }, next)).toEqual(['next valley']);
    });

    it('weights the height more than the distance', () => {
        expect(
            select({ station: 'high', elevationM: 1700, location: at(1) }, { station: 'runs', elevationM: 1500, location: at(9) })
        ).toEqual(['runs']);
    });

    it('does not doubt a 0 because of snow far away', () => {
        const bare = { station: 'bare', elevationM: 1500, depthCm: 0, location: at(-9) };
        expect(select(bare, { station: 'snowy', elevationM: 1300, location: at(20) })).toEqual(['bare']);
    });

    it('leaves out stations that are too far away, too high or too low', () => {
        expect(
            select(
                { elevationM: 1500, location: at(31) },
                { elevationM: 1760, location: at(11) },
                { elevationM: 2150 },
                { elevationM: 550 }
            )
        ).toEqual([]);
        expect(select({ station: 'just above', elevationM: 2090 })).toEqual(['just above']);
    });

    it('takes distant stations inside a large ski area', () => {
        const large = { ...AREA, region: snowStationBox(skiArea({ name: 'X', anchor: at(9) })) };
        expect(selectSnowMeasurements(large, [stored({ elevationM: 2000, location: at(15) })], NOW)).toHaveLength(1);
    });

    it('takes any elevation if that of the ski area is unknown', () => {
        expect(selectSnowMeasurements(skiArea({ name: 'X' }), [stored({ elevationM: 3500 })], NOW)).toHaveLength(1);
    });

    it('leaves out old and impossible values', () => {
        expect(select({ measuredAt: new Date('2026-12-22T05:00:00Z') }, { depthCm: -3 }, { depthCm: 4000 })).toEqual([]);
    });

    it('does not believe a 0 while a station that is not higher has snow', () => {
        const broken = { station: 'broken', elevationM: 1950, depthCm: 0 };
        expect(select(broken, { station: 'snowy', elevationM: 1500 })).toEqual(['snowy']);
        // the snowy one is below the ski area, but still tells
        expect(select(broken, { station: 'valley', elevationM: 550 })).toEqual([]);
    });

    it('believes a 0 below the snow or without any', () => {
        expect(select({ station: 'valley', elevationM: 750, depthCm: 0 }, { station: 'top', elevationM: 1900 })).toEqual(['top', 'valley']);
        expect(select({ station: 'autumn', depthCm: 0 })).toEqual(['autumn']);
    });
});

describe('mountainAndValley (FR-SEARCH-015)', () => {
    const split = (area: typeof AREA, ...candidates: Parameters<typeof measurement>[0][]): (string | undefined)[] => {
        const { mountain, valley } = mountainAndValley(
            area,
            selectSnowMeasurements(
                area,
                candidates.map((each) => stored(each)),
                NOW
            )
        );
        return [mountain?.station, valley?.station];
    };

    it('takes the upper half of the ski area as mountain, or what is about at the height of its runs', () => {
        const high = { station: 'high', elevationM: 1350 };
        const low = { station: 'low', elevationM: 1190 };
        expect(split(AREA, high, low)).toEqual(['high', 'low']);
        expect(split(AREA, high)).toEqual(['high', undefined]);
        expect(split(AREA, low)).toEqual([undefined, 'low']);
        expect(split({ ...AREA, runElevationM: 1250 }, low)).toEqual(['low', undefined]);
    });

    it('takes a station farther away for the mountain', () => {
        expect(split(AREA, { station: 'next valley', elevationM: 1300, location: at(20) }, { station: 'low', elevationM: 900 })).toEqual([
            'next valley',
            'low',
        ]);
    });

    it('gives none if the elevation of the ski area is unknown', () => {
        expect(split(skiArea({ name: 'X' }), {})).toEqual([undefined, undefined]);
    });
});

describe('measuringDay (ADR-0055)', () => {
    it.each([
        ['the Alps', 10, '2026-12-23T23:40:00Z', '2026-12-24'],
        ['Colorado', -106, '2026-12-24T05:00:00Z', '2026-12-23'],
        ['Japan', 138, '2026-12-23T22:00:00Z', '2026-12-24'],
    ])('is the day at the station in %s', (_place, lon, time, day) => {
        expect(measuringDay({ location: { lon, lat: 40 }, measuredAt: new Date(time) })).toBe(day);
    });
});

describe('snowCollectionArea (ADR-0055)', () => {
    it('reaches 30 km around every ski area', () => {
        const { lon, lat } = AREA.anchor;
        const area = snowCollectionArea([AREA, skiArea({ name: 'Far', anchor: { lon: -106, lat: 39 } })]);
        expect(area.contains({ lon, lat: lat + 0.25 })).toBe(true);
        expect(area.contains({ lon, lat: lat + 0.4 })).toBe(false);
        expect(area.contains({ lon: -106.2, lat: 39 })).toBe(true);
    });

    it('reaches 80 km for a sparse network, as far as stations count for the snow reliability', () => {
        const { lon, lat } = AREA.anchor;
        const area = snowCollectionArea([AREA], { isSparse: true });
        expect(area.contains({ lon, lat: lat + 0.7 })).toBe(true);
        expect(area.contains({ lon, lat: lat + 0.8 })).toBe(false);
    });

    it('reaches only the stations shown where there are no downhill runs', () => {
        const { lon, lat } = AREA.anchor;
        const area = snowCollectionArea([{ ...AREA, activities: ['nordic'] }]);
        expect(area.contains({ lon, lat: lat + 0.08 })).toBe(true);
        expect(area.contains({ lon, lat: lat + 0.25 })).toBe(false);
    });
});

describe('latestCollectionTime (ADR-0055)', () => {
    it.each([
        ['daily', '2026-12-24T10:59:59.000Z', '2026-12-23T11:00:00.000Z'],
        ['daily', '2026-12-24T11:00:00.000Z', '2026-12-24T11:00:00.000Z'],
        ['hourly', '2026-12-24T01:00:00.000Z', '2026-12-23T23:00:00.000Z'],
        ['hourly', '2026-12-24T14:30:00.000Z', '2026-12-24T14:00:00.000Z'],
    ] as const)('%s at %s', (publishes, now, expected) => {
        expect(latestCollectionTime(publishes, new Date(now)).toISOString()).toBe(expected);
    });
});

describe('startOfWinters (ADR-0054)', () => {
    it.each([
        ['2026-12-28T12:00:00Z', '2016-08-01'],
        ['2026-08-01T00:00:00Z', '2016-08-01'],
        ['2026-07-31T12:00:00Z', '2015-08-01'],
    ])('goes back ten complete winters from %s', (now, from) => {
        expect(startOfWinters(new Date(now), 10)).toEqual(new Date(`${from}T00:00:00Z`));
    });
});
