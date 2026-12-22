import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import { skiArea } from '~/fakes/ski-area-fixtures';

describe('ListSkiAreasUseCase (FR-SEARCH-015)', () => {
    it('lists the downhill ski areas, not the nordic-only ones', () => {
        const alpine = skiArea({ id: 'osm-relation-1', name: 'Alpine' });
        const both = skiArea({ id: 'osm-relation-2', name: 'Both', activities: ['nordic', 'downhill'] });
        const nordic = skiArea({ id: 'osm-relation-3', name: 'Nordic', activities: ['nordic'] });
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: new Date(0), areas: [alpine, both, nordic] });

        expect(new ListSkiAreasUseCase(index).execute()).toEqual({ items: [alpine, both], catalogVersion: 'v1' });
    });

    it('rejects requests before the first import', () => {
        expect(() => new ListSkiAreasUseCase(new SkiAreaIndex()).execute()).toThrow(CatalogNotReadyError);
    });
});
