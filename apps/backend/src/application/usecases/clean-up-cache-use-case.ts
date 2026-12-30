import type { CacheCleaner } from '@/application/ports/cache-cleaner';
import type { Logger } from '@/application/ports/logger';

const BYTES_PER_MB = 1_000_000;

/** Deletes old files from the cache folders that would otherwise grow without a limit (NFR-CACHE-004, ADR-0057). */
export class CleanUpCacheUseCase {
    constructor(
        private readonly cleaner: CacheCleaner,
        /** By folder, how long its files stay at least; others are never touched. */
        private readonly keepMs: Readonly<Record<string, number>>,
        private readonly log: Logger
    ) {}

    /** Never rejects: a folder that cannot be read is tried again the next time. */
    async execute(): Promise<void> {
        for (const [folder, ageMs] of Object.entries(this.keepMs)) {
            try {
                const { files, bytes } = await this.cleaner.deleteOlderThan(folder, ageMs);
                if (files === 0) continue;
                this.log.info(`Deleted ${files} old files (${Math.round(bytes / BYTES_PER_MB)} MB) from ${folder}/ in the cache`, {
                    folder,
                    files,
                    bytes,
                });
            } catch (reason) {
                const error = reason instanceof Error ? reason.message : String(reason);
                this.log.warn(`Old files in ${folder}/ of the cache could not be deleted: ${error}`, { folder, error });
            }
        }
    }
}
