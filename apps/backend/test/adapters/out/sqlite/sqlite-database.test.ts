import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';

describe('SqliteDatabase (ADR-0055)', () => {
    let dir: string;
    let migrations: string;
    let file: string;
    const migration = (name: string, sql: string): void => writeFileSync(join(migrations, name), sql);
    const open = (): SqliteDatabase => new SqliteDatabase(file, migrations);

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'slopescape-db-'));
        migrations = join(dir, 'migrations');
        file = join(dir, 'data', 'test.db');
        mkdirSync(migrations);
        migration('V001__first.sql', 'CREATE TABLE a (x INTEGER); INSERT INTO a VALUES (1);');
    });
    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('creates the folder and keeps the data in a single file', () => {
        const database = open();
        expect(readdirSync(join(dir, 'data'))).toEqual(['test.db']);
        database.close();
    });

    it('runs each migration once, also those added later', () => {
        open().close();
        migration('V002__second.sql', 'INSERT INTO a VALUES (2);');
        open().close();

        const database = open();
        expect(
            database
                .prepare('SELECT x FROM a')
                .all()
                .map(({ x }) => x)
        ).toEqual([1, 2]);
        database.close();
    });

    it('leaves the database as it was if a migration fails', () => {
        open().close();
        migration('V002__second.sql', 'INSERT INTO a VALUES (2);');
        migration('V003__broken.sql', 'INSERT INTO missing VALUES (3);');
        expect(open).toThrow('missing');

        rmSync(join(migrations, 'V003__broken.sql'));
        rmSync(join(migrations, 'V002__second.sql'));
        const database = open();
        expect(database.prepare('SELECT count(*) AS n FROM a').get()?.n).toBe(1);
        database.close();
    });

    it('does not open a database of a newer version', () => {
        migration('V002__second.sql', 'SELECT 1;');
        open().close();
        rmSync(join(migrations, 'V002__second.sql'));
        expect(open).toThrow('newer version');
    });

    it.each(['V003__gap.sql', 'V001__twice.sql', 'second.sql'])('refuses the file %s after the first migration', (name) => {
        migration(name, 'SELECT 1;');
        expect(open).toThrow('Expected migration');
    });
});
