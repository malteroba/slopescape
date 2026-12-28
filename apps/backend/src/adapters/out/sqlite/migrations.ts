import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION_FILE = /^V(\d{3})__\w+\.sql$/;

/**
 * The SQL of the files `V001__name.sql`, `V002__name.sql`, … of a folder in their order.
 *
 * @throws if a file has another name, or a number is missing or used twice: a migration would be left out unnoticed.
 */
export function readMigrations(dir: string): string[] {
    return readdirSync(dir)
        .toSorted()
        .map((name, i) => {
            const version = Number(MIGRATION_FILE.exec(name)?.[1]);
            if (version !== i + 1)
                throw new Error(`Expected migration ${i + 1} (V${String(i + 1).padStart(3, '0')}__name.sql), found ${name}`);
            return readFileSync(join(dir, name), 'utf8');
        });
}
