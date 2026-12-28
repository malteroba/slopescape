import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

/**
 * Each entry leads to the next version of the schema, `PRAGMA user_version`. Never change one that was released, add another.
 */
const MIGRATIONS: readonly string[] = [
    `
    CREATE TABLE station (
        id INTEGER PRIMARY KEY,
        network TEXT NOT NULL,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        lon REAL NOT NULL,
        lat REAL NOT NULL,
        elevation_m REAL NOT NULL,
        provider_name TEXT NOT NULL,
        provider_url TEXT NOT NULL,
        UNIQUE (network, code)
    ) STRICT;
    CREATE TABLE snow_depth (
        station_id INTEGER NOT NULL REFERENCES station (id),
        day TEXT NOT NULL,
        depth_cm INTEGER NOT NULL,
        measured_at INTEGER NOT NULL,
        PRIMARY KEY (station_id, day)
    ) STRICT, WITHOUT ROWID;
    `,
];

/** How long to wait for another program that is writing, e.g. an import. */
const BUSY_TIMEOUT_MS = 5_000;

/**
 * The database of the server in a single file (ADR-0055), created if missing. It keeps the default rollback journal: without
 * a write-ahead log beside it, the file can be copied on its own.
 */
export class SqliteDatabase {
    private readonly db: DatabaseSync;

    /** @param file Path, or `:memory:`. */
    constructor(file: string) {
        if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
        this.db = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS });
        try {
            this.migrate(file);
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

    private migrate(file: string): void {
        const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version);
        if (version > MIGRATIONS.length) throw new Error(`${file} was written by a newer version of SlopeScape (schema ${version}).`);
        if (version === MIGRATIONS.length) return;
        this.transaction(() => {
            for (const migration of MIGRATIONS.slice(version)) this.db.exec(migration);
            this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
        });
    }
}
