import { describe, expect, it } from 'vitest';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';

describe('SearchSkiAreasUseCase', () => {
    const calls: [string, number][] = [];
    const catalog: Pick<SkiAreaCatalog, 'search'> = {
        search: async (query, limit) => {
            calls.push([query, limit]);
            return [];
        },
    };

    it('searches with the trimmed query and the limit', async () => {
        calls.length = 0;
        await new SearchSkiAreasUseCase(catalog, 5).execute('  damüls ');

        expect(calls).toEqual([['damüls', 5]]);
    });

    it('does not search for too short queries', async () => {
        calls.length = 0;

        expect(await new SearchSkiAreasUseCase(catalog).execute(' d ')).toEqual([]);
        expect(calls).toEqual([]);
    });
});
