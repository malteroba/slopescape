import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSkiAreaFeaturesUseCase } from '@/application/usecases/get-ski-area-features-use-case';
import type { NeighbourKind, SkiLift, SkiRun } from '@/domain/ski-feature';
import { FakeSkiFeatureStore } from '~/fakes/fake-ski-data';
import { skiArea } from '~/fakes/ski-area-fixtures';

const lift = (name: string, neighbour?: NeighbourKind): SkiLift => ({ name, lines: [], ...(neighbour && { neighbour }) });
const run = (name: string, neighbour?: NeighbourKind): SkiRun => ({
    name,
    uses: ['downhill'],
    difficulty: 'easy',
    isArea: false,
    lines: [],
    ...(neighbour && { neighbour }),
});

const namesWith = async (hideCutNeighbours: boolean): Promise<(string | undefined)[]> => {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: new Date(0), areas: [skiArea({ id: 'area', name: 'Pitztal' })] });
    const store = new FakeSkiFeatureStore();
    await store.save('area', {
        lifts: [lift('own lift'), lift('connected lift', 'shown'), lift('cut lift', 'cut')],
        runs: [run('own run'), run('connected run', 'shown'), run('cut run', 'cut')],
    });
    const { features } = await new GetSkiAreaFeaturesUseCase({ index, store }, 'Fake', { hideCutNeighbours }).execute('area');
    return [...features.lifts, ...features.runs].map((feature) => feature.name);
};

describe('GetSkiAreaFeaturesUseCase (ADR-0035)', () => {
    it('leaves out cut neighbours that are not connected', async () => {
        expect(await namesWith(true)).toEqual(['own lift', 'connected lift', 'own run', 'connected run']);
    });

    it('keeps them if configured', async () => {
        expect(await namesWith(false)).toHaveLength(6);
    });
});
