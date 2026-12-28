import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { measurement } from '~/fakes/fake-weather';

describe('SqliteDatabase (ADR-0055)', () => {
    let dir: string;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'slopescape-db-'));
    });
    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('creates the folder and keeps the data in a single file', () => {
        const file = join(dir, 'data', 'test.db');
        const first = new SqliteDatabase(file);
        new SqliteSnowDepthStore(first).save('slf', [measurement()]);
        expect(readdirSync(join(dir, 'data'))).toEqual(['test.db']);
        first.close();

        const second = new SqliteDatabase(file);
        expect(second.prepare('SELECT count(*) AS n FROM snow_depth').get()?.n).toBe(1);
        second.close();
    });

    it('does not open a database of a newer version', () => {
        const file = join(dir, 'test.db');
        const database = new SqliteDatabase(file);
        database.prepare('PRAGMA user_version = 99').run();
        database.close();
        expect(() => new SqliteDatabase(file)).toThrow('newer version');
    });
});
