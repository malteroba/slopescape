import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import { CatalogNotReadyError, SkiAreaNotFoundError } from '@/domain/errors';
import { skiArea } from '~/fakes/ski-area-fixtures';

describe('GetSkiAreaUseCase', () => {
    const area = skiArea({ id: 'osm-relation-6940815', name: 'Damüls Mellau' });

    it('returns the ski area by ID', () => {
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: new Date(0), areas: [area] });

        expect(new GetSkiAreaUseCase(index).execute('osm-relation-6940815')).toBe(area);
    });

    it('rejects unknown IDs', () => {
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: new Date(0), areas: [area] });

        expect(() => new GetSkiAreaUseCase(index).execute('osm-relation-1')).toThrow(SkiAreaNotFoundError);
    });

    it('rejects requests before the first import', () => {
        expect(() => new GetSkiAreaUseCase(new SkiAreaIndex()).execute('osm-relation-6940815')).toThrow(CatalogNotReadyError);
    });
});
