import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { readMigrations } from './migrations';

/** How long to wait for another program that is writing, e.g. an import. */
const BUSY_TIMEOUT_MS = 5_000;

/**
 * The database of the server in a single file (ADR-0055), created if missing. It keeps the default rollback journal: without
 * a write-ahead log beside it, the file can be copied on its own.
 */
export class SqliteDatabase {
    private readonly db: DatabaseSync;

    /**
     * @param file Path, or `:memory:`.
     * @param migrationsDir Folder of the SQL files that build the schema; those the file does not have yet are run.
     */
    constructor(file: string, migrationsDir: string) {
        if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
        this.db = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS });
        try {
            this.migrate(file, readMigrations(migrationsDir));
        } catch (error) {
            this.db.close();
            throw error;
        }
    }

    prepare(sql: string): StatementSync {
        return this.db.prepare(sql);
    }

    /** Runs all writes of `work` or none. */
    transaction(work: () => void): void {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            work();
            this.db.exec('COMMIT');
        } catch (error) {
            // some errors, e.g. a full disk, have ended the transaction already
            if (this.db.isTransaction) this.db.exec('ROLLBACK');
            throw error;
        }
    }

    close(): void {
        this.db.close();
    }

    /** `PRAGMA user_version` is the number of the last migration run. */
    private migrate(file: string, migrations: readonly string[]): void {
        const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version);
        if (version > migrations.length) throw new Error(`${file} was written by a newer version of SlopeScape (schema ${version}).`);
        if (version === migrations.length) return;
        this.transaction(() => {
            for (const migration of migrations.slice(version)) this.db.exec(migration);
            this.db.exec(`PRAGMA user_version = ${migrations.length}`);
        });
    }
}
