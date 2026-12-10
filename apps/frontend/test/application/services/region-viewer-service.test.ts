import { describe, expect, it } from 'vitest';
import { RegionViewerService } from '@/application/services/region-viewer-service';
import { FakeSceneRenderer, FakeStatusView, FakeTerrainRepository } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('RegionViewerService', () => {
    it('loads terrain, renders it and shows the attribution', async () => {
        const repository = new FakeTerrainRepository();
        const renderer = new FakeSceneRenderer();
        const status = new FakeStatusView();

        await new RegionViewerService(repository, renderer, status, { maxGridSize: 256 }).selectRegion(bbox);

        expect(repository.requests).toEqual([{ bbox, maxSize: 256 }]);
        expect(renderer.shown).toHaveLength(1);
        expect(status.events).toEqual(['loading', 'attributions:fake attribution']);
    });

    it('reports loading errors without rendering', async () => {
        const repository = new FakeTerrainRepository();
        repository.failWith = new Error('Region too large');
        const renderer = new FakeSceneRenderer();
        const status = new FakeStatusView();

        await new RegionViewerService(repository, renderer, status).selectRegion(bbox);

        expect(renderer.shown).toHaveLength(0);
        expect(status.events).toEqual(['loading', 'error:Region too large']);
    });
});
