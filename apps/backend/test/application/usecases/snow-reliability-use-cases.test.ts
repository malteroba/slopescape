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
    rate: RateSnowReliabilityUseCase;
    season: GetSnowSeasonUseCase;
} => {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas });
    const ratings = new SnowRatings();
    const now = (): number => NOW.getTime();
    return {
        index,
        ratings,
        history,
        rate: new RateSnowReliabilityUseCase(index, history, ratings, new FakeLogger(), now),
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
        expect(found.season.usual[60]).toMatchObject({ lowCm: 10, highCm: 80 });
        expect(season.execute('far')).toBeUndefined();
        expect(() => season.execute('unknown')).toThrow(SkiAreaNotFoundError);
    });

    it('takes a station whose current snow depth is shown, whatever its height, before one closer to the height of the runs', async () => {
        const shown: NearbySnowMeasurement[] = [];
        const { rate, season } = setup(undefined, undefined, () => shown);
        await rate.execute();
        shown.push({ ...measurement({ station: 'Station 8', elevationM: 1900, provider: RECORDS[7]!.station.provider }), distanceKm: 0 });
        expect(season.execute('a')!.station.id).toBe(8);
        // another one, without past winters
        shown[0] = { ...shown[0]!, station: 'New' };
        expect(season.execute('a')!.station.id).toBe(4);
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
