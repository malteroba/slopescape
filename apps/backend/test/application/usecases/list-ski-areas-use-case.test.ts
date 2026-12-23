import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import { skiArea } from '~/fakes/ski-area-fixtures';

const statistics = { runLengthKm: { easy: 2 } };

describe('ListSkiAreasUseCase (FR-SEARCH-015)', () => {
    it('lists the downhill ski areas, not the nordic-only ones', () => {
        const alpine = skiArea({ id: 'osm-relation-1', name: 'Alpine', statistics });
        const both = skiArea({ id: 'osm-relation-2', name: 'Both', activities: ['nordic', 'downhill'], statistics });
        const nordic = skiArea({ id: 'osm-relation-3', name: 'Nordic', activities: ['nordic'], statistics });
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: new Date(0), areas: [alpine, both, nordic] });

        expect(new ListSkiAreasUseCase(index).execute()).toEqual({ items: [alpine, both], catalogVersion: 'v1' });
    });

    it('leaves out ski areas without runs, but not those whose runs have no difficulty', () => {
        const unrated = skiArea({ id: 'osm-relation-1', name: 'Unrated', statistics: { runLengthKm: { other: 3 } } });
        const gondola = skiArea({
            id: 'osm-relation-2',
            name: 'Gondola',
            liftCount: 1,
            statistics: { runLengthKm: {}, minElevationM: 3349, maxElevationM: 4503 },
        });
        const unknown = skiArea({ id: 'osm-relation-3', name: 'Unknown', statistics: undefined });
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: new Date(0), areas: [unrated, gondola, unknown] });

        expect(new ListSkiAreasUseCase(index).execute().items).toEqual([unrated]);
    });

    it('rejects requests before the first import', () => {
        expect(() => new ListSkiAreasUseCase(new SkiAreaIndex()).execute()).toThrow(CatalogNotReadyError);
    });
});
