import { describe, expect, it } from 'vitest';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthStore, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const FROM = new Date('2016-08-01T00:00:00Z');
const catalog = { load: async () => ({ version: 'v1', importedAt: NOW, areas: [skiArea({ name: 'Damüls' })] }) };

/** Fails after the given parts if there is an error. */
const archiveOf = (parts: SnowMeasurement[][], error?: Error): SnowDepthArchive => ({
    id: 'one',
    async *read(area) {
        for (const part of parts) yield part.filter(({ location }) => area.contains(location));
        if (error) throw error;
    },
});

describe('ImportSnowDepthsUseCase (ADR-0055)', () => {
    it('adds the possible values of the stations around the ski areas', async () => {
        const store = new FakeSnowDepthStore();
        const parts = [
            [measurement(), measurement({ stationId: 'far', location: { lon: 16, lat: 48 } })],
            [measurement({ depthCm: 90 }), measurement({ stationId: '2', depthCm: -5 })],
        ];
        const result = await new ImportSnowDepthsUseCase(catalog, store, new FakeLogger(), () => NOW.getTime()).execute(
            archiveOf(parts),
            FROM
        );

        expect(result).toEqual({ stations: 1, measurements: 2 });
        expect(store.findLatest('one').map(({ depthCm }) => depthCm)).toEqual([85, 90]);
        // the server still reads the current values
        expect(store.collectedAt('one')).toBeUndefined();
    });

    it('keeps what was read before a failure', async () => {
        const store = new FakeSnowDepthStore();
        const useCase = new ImportSnowDepthsUseCase(catalog, store, new FakeLogger(), () => NOW.getTime());
        await expect(useCase.execute(archiveOf([[measurement()]], new Error('down')), FROM)).rejects.toThrow('down');
        expect(store.findLatest('one')).toHaveLength(1);
    });

    it('needs the ski areas', async () => {
        const useCase = new ImportSnowDepthsUseCase({ load: async () => undefined }, new FakeSnowDepthStore(), new FakeLogger());
        await expect(useCase.execute(archiveOf([]), FROM)).rejects.toThrow('import:skidata');
    });
});
