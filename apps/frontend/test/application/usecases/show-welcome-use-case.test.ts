import { describe, expect, it } from 'vitest';
import type { WelcomeContent } from '@/application/ports/welcome-view';
import { ShowWelcomeUseCase } from '@/application/usecases/show-welcome-use-case';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import { FakeSkiAreaView } from '~/fakes/fake-ports';

const area = (id: string): SkiArea => ({
    id,
    name: id,
    countryCode: 'AT',
    country: 'Austria',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
});

function setup(current = true): { useCase: ShowWelcomeUseCase; shown: WelcomeContent[]; view: FakeSkiAreaView; clears: number[] } {
    const shown: WelcomeContent[] = [];
    const clears: number[] = [];
    const view = new FakeSkiAreaView();
    const useCase = new ShowWelcomeUseCase(
        {
            loader: { clear: () => (clears.push(1), () => current) },
            skiAreaView: view,
            welcome: { show: (content) => void shown.push(content), hide: () => undefined },
            catalog: {
                get: async (id) => {
                    if (id === 'gone') throw new Error('unknown');
                    return area(id);
                },
            },
        },
        ['a', 'b', 'gone', 'c']
    );
    return { useCase, shown, view, clears };
}

describe('ShowWelcomeUseCase (FR-SEARCH-012)', () => {
    it('clears the region, shows the start screen and the popular ski areas once looked up', async () => {
        const { useCase, shown, view, clears } = setup();

        await useCase.execute();

        expect(clears).toHaveLength(1);
        expect(view.shown).toEqual([undefined]);
        expect(shown).toEqual([
            { popular: [] },
            // without the unknown one
            { popular: [area('a'), area('b'), area('c')] },
        ]);
    });

    it('does not show the start screen again after another selection', async () => {
        const { useCase, shown } = setup(false);

        await useCase.execute();

        expect(shown).toHaveLength(1);
    });
});
