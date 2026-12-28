import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { BoundingBox } from '@/domain/bounding-box';
import { measurement } from '~/fakes/fake-weather';

const MIGRATIONS = fileURLToPath(new URL('../../../../migrations', import.meta.url));

function setup(): { store: SqliteSnowDepthStore; stations: () => unknown[]; depths: () => unknown[]; changes: () => unknown } {
    const database = new SqliteDatabase(':memory:', MIGRATIONS);
    const rows = (sql: string): unknown[] =>
        database
            .prepare(sql)
            .all()
            .map((row) => ({ ...row }));
    return {
        store: new SqliteSnowDepthStore(database),
        stations: () => rows('SELECT network, code, name FROM station ORDER BY id'),
        depths: () =>
            rows('SELECT code, day, depth_cm AS cm FROM snow_depth JOIN station ON station.id = station_id ORDER BY station_id, day'),
        changes: () => database.prepare('SELECT total_changes() AS n').get()?.n,
    };
}
const at = (time: string, depthCm: number): ReturnType<typeof measurement> => measurement({ measuredAt: new Date(time), depthCm });

describe('SqliteSnowDepthStore (ADR-0055)', () => {
    it('keeps the latest value of each day in whole centimetres', () => {
        const { store, depths } = setup();
        store.save('slf', [at('2026-12-23T11:00:00Z', 80)]);
        store.save('slf', [at('2026-12-24T11:00:00Z', 85.6)]);
        store.save('slf', [at('2026-12-24T09:00:00Z', 82)]);

        expect(depths()).toEqual([
            { code: '1', day: '2026-12-23', cm: 80 },
            { code: '1', day: '2026-12-24', cm: 86 },
        ]);
    });

    it('takes over a corrected value and writes nothing for the same one', () => {
        const { store, depths, changes } = setup();
        store.save('slf', [measurement({ depthCm: 850 })]);
        store.save('slf', [measurement({ depthCm: 85 })]);
        expect(depths()).toEqual([{ code: '1', day: '2026-12-24', cm: 85 }]);

        const before = changes();
        store.save('slf', [measurement({ depthCm: 85 })]);
        expect(changes()).toBe(before);
    });

    it('tells stations with the same id apart by their network and follows a new name', () => {
        const { store, stations } = setup();
        store.save('slf', [measurement({ station: 'Uga' })]);
        store.save('dwd', [measurement({ station: 'Other' })]);
        store.save('slf', [measurement({ station: 'Uga Alp' })]);

        expect(stations()).toEqual([
            { network: 'slf', code: '1', name: 'Uga Alp' },
            { network: 'dwd', code: '1', name: 'Other' },
        ]);
    });

    it('finds the latest value of the stations of a network in a box', () => {
        const { store } = setup();
        const latest = at('2026-12-24T11:00:00Z', 85);
        store.save('slf', [at('2026-12-23T11:00:00Z', 80), latest]);
        store.save('slf', [measurement({ stationId: 'far', location: { lon: 7, lat: 46 } })]);
        store.save('slf', [{ ...at('2026-12-20T11:00:00Z', 60), stationId: 'silent' }]);
        store.save('dwd', [measurement()]);
        const box = BoundingBox.create(9, 47, 10, 48);

        expect(store.findLatest('slf', box, new Date('2026-12-22T06:00:00Z'))).toEqual([latest]);
        expect(store.findLatest('slf', box, new Date('2026-12-24T11:00:01Z'))).toEqual([]);
    });

    it('stores all measurements or none', () => {
        const { store, stations } = setup();
        expect(() => store.save('slf', [measurement(), measurement({ stationId: '2', depthCm: NaN })])).toThrow();
        expect(stations()).toEqual([]);
        store.save('slf', [measurement()]);
        expect(stations()).toHaveLength(1);
    });
});
