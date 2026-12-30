import { describe, expect, it } from 'vitest';
import type { CacheCleaner } from '@/application/ports/cache-cleaner';
import { CleanUpCacheUseCase } from '@/application/usecases/clean-up-cache-use-case';
import { FakeLogger } from '~/fakes/fake-logger';

describe('CleanUpCacheUseCase (NFR-CACHE-004)', () => {
    it('cleans each folder by its own age, says what went, and goes on after a failure', async () => {
        const calls: [string, number][] = [];
        const cleaner: CacheCleaner = {
            deleteOlderThan: async (folder, ageMs) => {
                calls.push([folder, ageMs]);
                if (folder === 'broken') throw new Error('no access');
                return folder === 'textures' ? { files: 3, bytes: 12_000_000 } : { files: 0, bytes: 0 };
            },
        };
        const log = new FakeLogger();

        await new CleanUpCacheUseCase(cleaner, { broken: 1, textures: 2, layers: 3 }, log).execute();

        expect(calls).toEqual([
            ['broken', 1],
            ['textures', 2],
            ['layers', 3],
        ]);
        expect(log.messages('info')).toEqual(['Deleted 3 old files (12 MB) from textures/ in the cache']);
        expect(log.messages('warn')).toEqual(['Old files in broken/ of the cache could not be deleted: no access']);
    });
});
