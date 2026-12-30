import { describe, expect, it } from 'vitest';
import { RefreshMapLayerUseCase } from '@/application/usecases/refresh-map-layer-use-case';
import { LayerUnavailableError, SkiAreaNotFoundError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { skiArea } from '~/fakes/ski-area-fixtures';

const area = skiArea({ id: 'osm-relation-1', name: 'Damüls Mellau' });

describe('RefreshMapLayerUseCase (ADR-0058)', () => {
    it('refreshes the layer in the region of the ski area', async () => {
        const calls: unknown[][] = [];
        const log = new FakeLogger();
        const getMapLayer = {
            execute: async (...args: unknown[]) => {
                calls.push(args);
                return { features: [], attribution: '' };
            },
        };

        await new RefreshMapLayerUseCase({ execute: () => area }, getMapLayer, log).execute(area.id, 'buildings');

        expect(calls).toEqual([['buildings', area.region, { refresh: true }]]);
        expect(log.messages('info').at(-1)).toBe('Refreshed the layer buildings of Damüls Mellau: 0 features');
    });

    it('logs a failure instead of rejecting', async () => {
        const log = new FakeLogger();
        const getMapLayer = { execute: () => Promise.reject(new LayerUnavailableError('Overpass down')) };

        await new RefreshMapLayerUseCase({ execute: () => area }, getMapLayer, log).execute(area.id, 'buildings');

        expect(log.messages('error')).toEqual(['The layer buildings of Damüls Mellau could not be refreshed: Overpass down']);
    });

    it('throws at once for an unknown ski area', () => {
        const getSkiArea = {
            execute: (id: string): never => {
                throw new SkiAreaNotFoundError(id);
            },
        };
        const getMapLayer = { execute: () => Promise.resolve({ features: [], attribution: '' }) };

        expect(() => new RefreshMapLayerUseCase(getSkiArea, getMapLayer, new FakeLogger()).execute('nope', 'buildings')).toThrow(
            SkiAreaNotFoundError
        );
    });
});
