import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { BoundingBox } from '@/domain/bounding-box';
import { NOW, measurement } from '~/fakes/fake-weather';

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
        store.save('slf', [at('2026-12-23T11:00:00Z', 80)], NOW);
        store.save('slf', [at('2026-12-24T11:00:00Z', 85.6)], NOW);
        store.save('slf', [at('2026-12-24T09:00:00Z', 82)], NOW);

        expect(depths()).toEqual([
            { code: '1', day: '2026-12-23', cm: 80 },
            { code: '1', day: '2026-12-24', cm: 86 },
        ]);
    });

    it('takes over a corrected value and writes only the time for the same one', () => {
        const { store, depths, changes } = setup();
        store.save('slf', [measurement({ depthCm: 850 })], NOW);
        store.save('slf', [measurement({ depthCm: 85 })], NOW);
        expect(depths()).toEqual([{ code: '1', day: '2026-12-24', cm: 85 }]);

        const before = changes();
        store.save('slf', [measurement({ depthCm: 85 })], NOW);
        expect(changes()).toBe(Number(before) + 1);
    });

    it('tells stations with the same id apart by their network and follows a new name', () => {
        const { store, stations } = setup();
        store.save('slf', [measurement({ station: 'Uga' })], NOW);
        store.save('dwd', [measurement({ station: 'Other' })], NOW);
        store.save('slf', [measurement({ station: 'Uga Alp' })], NOW);

        expect(stations()).toEqual([
            { network: 'slf', code: '1', name: 'Uga Alp' },
            { network: 'dwd', code: '1', name: 'Other' },
        ]);
    });

    it('finds the latest value of the stations of a network in a box', () => {
        const { store } = setup();
        const latest = at('2026-12-24T11:00:00Z', 85);
        store.save('slf', [at('2026-12-23T11:00:00Z', 80), latest], NOW);
        store.save('slf', [measurement({ stationId: 'far', location: { lon: 7, lat: 46 } })], NOW);
        store.save('slf', [{ ...at('2026-12-20T11:00:00Z', 60), stationId: 'silent' }], NOW);
        store.save('dwd', [measurement()], NOW);
        const box = BoundingBox.create(9, 47, 10, 48);

        expect(store.findLatest('slf', box, new Date('2026-12-22T06:00:00Z'), '2026-11-01')).toEqual([{ ...latest, seasonDays: 2 }]);
        expect(store.findLatest('slf', box, new Date('2026-12-22T06:00:00Z'), '2026-12-24')).toMatchObject([{ seasonDays: 1 }]);
        expect(store.findLatest('slf', box, new Date('2026-12-24T11:00:01Z'), '2026-11-01')).toEqual([]);
    });

    it('remembers when a network was collected, also without stations', () => {
        const { store } = setup();
        expect(store.collectedAt('slf')).toBeUndefined();
        store.save('slf', [], new Date('2026-12-23T11:00:00Z'));
        store.save('slf', [], NOW);
        expect(store.collectedAt('slf')).toEqual(NOW);
        expect(store.collectedAt('dwd')).toBeUndefined();
    });

    it('adds values of an archive without replacing later ones of the day or counting as collected', () => {
        const { store, depths } = setup();
        store.save('slf', [at('2026-12-24T11:00:00Z', 85)], NOW);
        store.add('slf', [at('2026-12-23T06:00:00Z', 70), at('2026-12-24T06:00:00Z', 80)]);
        store.add('dwd', [measurement()]);

        expect(depths()).toEqual([
            { code: '1', day: '2026-12-23', cm: 70 },
            { code: '1', day: '2026-12-24', cm: 85 },
            { code: '1', day: '2026-12-24', cm: 85 },
        ]);
        expect(store.collectedAt('slf')).toEqual(NOW);
        expect(store.collectedAt('dwd')).toBeUndefined();
    });

    it('remembers the last import of an archive and when its edition was compared', () => {
        const { store } = setup();
        const from = new Date('2016-08-01T00:00:00Z');
        const later = new Date('2027-08-01T00:00:00Z');
        expect(store.archiveImport('slf')).toBeUndefined();
        store.markImported('slf', { from, importedAt: NOW, edition: '2023' });
        expect(store.archiveImport('slf')).toEqual({ from, importedAt: NOW, edition: '2023', checkedAt: NOW });
        store.markChecked('slf', later);
        expect(store.archiveImport('slf')).toEqual({ from, importedAt: NOW, edition: '2023', checkedAt: later });
        store.markImported('slf', { from: later, importedAt: later, edition: undefined });
        expect(store.archiveImport('slf')).toEqual({ from: later, importedAt: later, edition: undefined, checkedAt: later });
        expect(store.archiveImport('dwd')).toBeUndefined();
    });

    it('stores all measurements or none', () => {
        const { store, stations } = setup();
        expect(() => store.save('slf', [measurement(), measurement({ stationId: '2', depthCm: NaN })], NOW)).toThrow();
        expect(stations()).toEqual([]);
        store.save('slf', [measurement()], NOW);
        expect(stations()).toHaveLength(1);
    });
});
