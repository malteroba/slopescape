import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { SqliteSnowHistory } from '@/adapters/out/sqlite/sqlite-snow-history';
import { measurement } from '~/fakes/fake-weather';

const MIGRATIONS = fileURLToPath(new URL('../../../../migrations', import.meta.url));
const at = (day: string, depthCm: number, stationId = '1'): ReturnType<typeof measurement> =>
    measurement({ stationId, measuredAt: new Date(`${day}T06:00:00Z`), depthCm });

describe('SqliteSnowHistory (ADR-0055)', () => {
    it('reads what the store has written', () => {
        const database = new SqliteDatabase(':memory:', MIGRATIONS);
        const store = new SqliteSnowDepthStore(database);
        const history = new SqliteSnowHistory(database);
        store.add('slf', [
            at('2026-11-30', 40),
            at('2026-12-01', 29),
            at('2026-12-02', 30),
            at('2027-01-01', 0),
            at('2026-12-01', 99, '2'),
        ]);

        const [{ id, ...station } = { id: 0 }] = history.stations();
        const { station: name, location, elevationM, provider } = measurement();
        expect(station).toEqual({ station: name, location, elevationM, provider });
        expect(history.stations()).toHaveLength(2);
        expect(history.snowDaysByMonth(id, '2026-12-01', 30)).toEqual([
            { month: '2026-12', measuredDays: 2, snowDays: 1 },
            { month: '2027-01', measuredDays: 1, snowDays: 0 },
        ]);
        expect([...history.depthsByDay(id, '2026-12-02')]).toEqual([
            ['2026-12-02', 30],
            ['2027-01-01', 0],
        ]);
    });

    it('changes its version with every import of an archive', () => {
        const database = new SqliteDatabase(':memory:', MIGRATIONS);
        const store = new SqliteSnowDepthStore(database);
        const history = new SqliteSnowHistory(database);
        const from = new Date('2016-08-01');
        const versions = [history.archiveVersion()];
        store.markImported('slf', { from, importedAt: new Date('2026-12-28'), edition: undefined });
        versions.push(history.archiveVersion());
        store.markImported('slf', { from, importedAt: new Date('2027-08-01'), edition: undefined });
        versions.push(history.archiveVersion());
        expect(new Set(versions).size).toBe(3);
    });
});
