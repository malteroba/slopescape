import { describe, expect, it } from 'vitest';
import type { SkiAreaListView } from '@/application/ports/ski-area-list-view';
import { ShowSkiAreaListUseCase } from '@/application/usecases/show-ski-area-list-use-case';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListQuery, type SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import { FakeSkiAreaView } from '~/fakes/fake-ports';

const QUERY: SkiAreaListQuery = { tab: 'list', filter: { ...NO_FILTER, countries: ['AT'] }, sort: DEFAULT_SORT };
const AREAS: SkiAreaOverview[] = [{ id: 'a', name: 'A', countryCode: 'AT', country: 'Austria', location: { lon: 11, lat: 47 } }];

function setup(list: () => Promise<SkiAreaOverview[]>): { useCase: ShowSkiAreaListUseCase; calls: unknown[][]; view: FakeSkiAreaView } {
    const calls: unknown[][] = [];
    const record =
        (name: string) =>
        (...args: unknown[]): void =>
            void calls.push([name, ...args]);
    const skiAreaList: SkiAreaListView = {
        show: record('show'),
        showAreas: record('showAreas'),
        showError: record('showError'),
        hide: record('hide'),
        setUnits: record('setUnits'),
    };
    const view = new FakeSkiAreaView();
    const useCase = new ShowSkiAreaListUseCase({
        loader: { clear: () => (calls.push(['clear']), () => true) },
        skiAreaView: view,
        welcome: { hide: record('hideWelcome') },
        skiAreaList,
        catalog: { list },
        store: { load: () => QUERY },
    });
    return { useCase, calls, view };
}

describe('ShowSkiAreaListUseCase (FR-SEARCH-015)', () => {
    it('replaces the region or start screen by the list, filtered as kept', async () => {
        const { useCase, calls, view } = setup(async () => AREAS);

        await useCase.execute();

        expect(view.shown).toEqual([undefined]);
        expect(calls).toEqual([['clear'], ['hideWelcome'], ['show', QUERY], ['showAreas', AREAS]]);
    });

    it('loads the ski areas only once', async () => {
        let loads = 0;
        const { useCase } = setup(async () => (loads++, AREAS));

        await useCase.execute();
        await useCase.execute();

        expect(loads).toBe(1);
    });

    it('shows a failure and tries again the next time', async () => {
        const results = [Promise.reject(new Error('not ready')), Promise.resolve(AREAS)];
        const { useCase, calls } = setup(() => results.shift()!);

        await useCase.execute();
        expect(calls.at(-1)).toEqual(['showError', 'not ready']);

        await useCase.execute();
        expect(calls.at(-1)).toEqual(['showAreas', AREAS]);
    });
});
