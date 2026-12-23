import { describe, expect, it } from 'vitest';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import { FakeRegionLoader, FakeSkiAreaView } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('SelectRegionUseCase', () => {
    it('clears the shown ski area and loads the region', async () => {
        const loader = new FakeRegionLoader();
        const view = new FakeSkiAreaView();

        await new SelectRegionUseCase(loader, view).execute(bbox);

        expect(view.shown).toEqual([undefined]);
        expect(loader.loads).toEqual([{ request: { bbox }, current: true }]);
    });

    it('hides the start screen and the list of ski areas', async () => {
        let hidden = 0;
        const page = { hide: () => void hidden++ };

        await new SelectRegionUseCase(new FakeRegionLoader(), new FakeSkiAreaView(), page, page).execute(bbox);

        expect(hidden).toBe(2);
    });
});
