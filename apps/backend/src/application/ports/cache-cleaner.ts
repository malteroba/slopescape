/** Deletes what has been in the cache for long, whether it is still valid or not. */
export interface CacheCleaner {
    /** Deletes the files in a top-level folder of the cache that were written longer ago than `ageMs`; without the folder, none. */
    deleteOlderThan(folder: string, ageMs: number): Promise<{ files: number; bytes: number }>;
}
