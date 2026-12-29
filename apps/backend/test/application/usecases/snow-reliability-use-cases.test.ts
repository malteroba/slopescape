import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SnowRatings } from '@/application/services/snow-ratings';
import { GetSnowSeasonUseCase } from '@/application/usecases/get-snow-season-use-case';
import { RateSnowReliabilityUseCase } from '@/application/usecases/rate-snow-reliability-use-case';
import { CatalogNotReadyError, SkiAreaNotFoundError, SnowRatingsNotReadyError, WeatherUnavailableError } from '@/domain/errors';
import type { SkiArea } from '@/domain/ski-area';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowHistory, depthsOfWinters, snowStation } from '~/fakes/fake-snow-history';
import { NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const YEARS = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const AREA = skiArea({ id: 'a', name: 'Damüls', runElevationM: 1500 });
const FAR = skiArea({ id: 'far', name: 'Far', anchor: { lon: 20, lat: 47 }, runElevationM: 1500 });
/** Every second winter with much snow. */
const depths = (years = YEARS): Map<string, number> => depthsOfWinters(years, (year) => (year % 2 === 0 ? 80 : 10));

/** Eight stations at 1200 to 1900 m; the one at 1500 m has the id 4. */
const RECORDS = Array.from({ length: 8 }, (_, i) => ({
    station: snowStation({ id: i + 1, elevationM: 1200 + i * 100 }),
    depths: depths(),
}));

const setup = (
    history = new FakeSnowHistory(RECORDS),
    areas: SkiArea[] = [AREA, FAR],
    shownDepths: () => NearbySnowMeasurement[] = () => []
): {
    index: SkiAreaIndex;
    ratings: SnowRatings;
    history: FakeSnowHistory;
    log: FakeLogger;
    rate: RateSnowReliabilityUseCase;
    season: GetSnowSeasonUseCase;
} => {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas });
    const ratings = new SnowRatings();
    const log = new FakeLogger();
    const now = (): number => NOW.getTime();
    return {
        index,
        ratings,
        history,
        log,
        rate: new RateSnowReliabilityUseCase(index, history, ratings, log, now),
        season: new GetSnowSeasonUseCase(index, ratings, history, { execute: shownDepths }, now),
    };
};

describe('RateSnowReliabilityUseCase (FR-SNOW-001)', () => {
    it('rates the ski areas with enough stations', async () => {
        const { ratings, rate } = setup();
        expect(ratings.isReady).toBe(false);
        await rate.execute();
        expect(ratings.isReady).toBe(true);
        expect(ratings.reliabilityOf('a')!.snowDays).toBeCloseTo(0.5, 3);
        expect(ratings.reliabilityOf('far')).toBeUndefined();
        expect(ratings.stations).toHaveLength(8);
    });

    it('logs the share of the ski areas with runs that have a rating', async () => {
        const { log, rate } = setup(undefined, [AREA, FAR, skiArea({ id: 'nordic', name: 'Without downhill runs' })]);
        await rate.execute();
        expect(log.messages('info')).toEqual(['Rated the snow reliability of 1 of 2 ski areas (50 %) from 8 stations in 0 ms']);
    });

    it('calculates again only after a change of the ski areas or the archives', async () => {
        const { index, history, rate } = setup();
        await rate.execute();
        await rate.execute();
        expect(history.reads).toBe(1);
        history.archive = 'slf:2016-08-01';
        await rate.execute();
        expect(history.reads).toBe(2);
        index.replace({ version: 'v2', importedAt: NOW, areas: [AREA] });
        await rate.execute();
        expect(history.reads).toBe(3);
    });

    it('waits for the import where the stored ski areas are from an earlier version', async () => {
        const { index, ratings, rate } = setup(undefined, [skiArea({ id: 'a', name: 'Damüls' })]);
        await rate.execute();
        expect(ratings.isReady).toBe(false);
        index.replace({ version: 'v2', importedAt: NOW, areas: [AREA] });
        await rate.execute();
        expect(ratings.isReady).toBe(true);
    });

    it('fails before the first import', async () => {
        const rate = new RateSnowReliabilityUseCase(new SkiAreaIndex(), new FakeSnowHistory([]), new SnowRatings(), new FakeLogger());
        await expect(rate.execute()).rejects.toThrow(CatalogNotReadyError);
    });
});

describe('GetSnowSeasonUseCase (FR-SNOW-004)', () => {
    it('takes the station nearest to the runs in distance and height', async () => {
        const { rate, season } = setup();
        await rate.execute();
        const found = season.execute('a')!;
        expect(found.station.id).toBe(4);
        expect(found.usual!.depths[60]).toMatchObject({ lowCm: 10, highCm: 80 });
        expect(season.execute('far')).toBeUndefined();
        expect(() => season.execute('unknown')).toThrow(SkiAreaNotFoundError);
    });

    describe('with a current snow depth', () => {
        const shownAt = (id: number, elevationM: number): NearbySnowMeasurement => ({
            ...measurement({ ...snowStation({ id, elevationM }) }),
            distanceKm: 2,
        });
        /** Its current winter only, with this depth on every day. */
        const thisWinter = (depth: number): Map<string, number> => depthsOfWinters([2026], () => depth);

        it('takes that station, whatever its height, with its own past winters', async () => {
            const { rate, season } = setup(undefined, undefined, () => [shownAt(8, 1900), shownAt(1, 1200)]);
            await rate.execute();
            const found = season.execute('a')!;
            expect(found).toMatchObject({ station: { id: 8 }, distanceKm: 2 });
            expect(found.usual).toBeDefined();
            expect(found.usual!.substitute).toBeUndefined();
        });

        it('takes the past winters of the station nearby that differs the least, if they are too few', async () => {
            const withCurrent = (current: number): Map<string, number> => new Map([...depths(), ...thisWinter(current)]);
            const currents = [100, 60, 130, 90];
            const records = [
                ...RECORDS.map((record, i) => ({ ...record, depths: withCurrent(currents[i] ?? 300) })),
                { station: snowStation({ id: 9, elevationM: 1350 }), depths: thisWinter(95) },
            ];
            const { rate, season } = setup(new FakeSnowHistory(records), undefined, () => [shownAt(9, 1350)]);
            await rate.execute();
            const found = season.execute('a')!;
            expect(found.station.id).toBe(9);
            expect(found.season.currentCm[0]).toBe(95);
            // both 1 and 4 differ by 5 cm, which is less at 100 cm
            expect(found.usual!.substitute).toMatchObject({ station: { id: 1 }, distanceKm: 0 });
        });

        it('has no past winters if no station nearby is comparable', async () => {
            const records = [
                ...RECORDS.map((record) => ({ ...record, depths: new Map([...depths(), ...thisWinter(100)]) })),
                { station: snowStation({ id: 9, elevationM: 1500 }), depths: thisWinter(50) },
            ];
            const { rate, season } = setup(new FakeSnowHistory(records), undefined, () => [shownAt(9, 1500)]);
            await rate.execute();
            const found = season.execute('a')!;
            expect(found.station.id).toBe(9);
            expect(found.usual).toBeUndefined();
        });
    });

    it('knows the season also while the current snow depths are not available', async () => {
        const { rate, season } = setup(undefined, undefined, () => {
            throw new WeatherUnavailableError('no network');
        });
        await rate.execute();
        expect(season.execute('a')!.station.id).toBe(4);
    });

    it('prefers a station that still measures', async () => {
        const records = RECORDS.map((record) => (record.station.id === 5 ? { ...record, depths: depths([...YEARS, 2026]) } : record));
        const { rate, season } = setup(new FakeSnowHistory(records));
        await rate.execute();
        expect(season.execute('a')!.station.id).toBe(5);
    });

    it('says that it is not known before the first rating, and has none for a ski area without known runs', async () => {
        const { rate, season } = setup(undefined, [AREA, skiArea({ id: 'b', name: 'Without runs' })]);
        expect(() => season.execute('a')).toThrow(SnowRatingsNotReadyError);
        await rate.execute();
        expect(season.execute('b')).toBeUndefined();
    });
});
