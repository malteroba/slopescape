import { describe, expect, it } from 'vitest';
import { DamLayer } from '@/application/layers/dam-layer';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { FakeDamRepository, fakeRegionData } from '~/fakes/fake-ports';

const bbox = { minLon: 12.7, minLat: 47.1, maxLon: 12.8, maxLat: 47.2 };

describe('DamLayer (FR-FEAT-025)', () => {
    it('describes the dams with their style and attribution', async () => {
        const dams = new FakeDamRepository();
        dams.result = { dams: [{ id: 'way/1', ring: [] }], attribution: 'dam data' };

        const loaded = await new DamLayer().load(fakeRegionData({ bbox }, { dams }));

        expect(dams.requests).toEqual([bbox]);
        expect(loaded).toEqual({
            attribution: 'dam data',
            build: {
                kind: 'dams',
                dams: dams.result.dams,
                water: [],
                style: { dams: DEFAULT_RENDERING_STYLE.dams, landCover: DEFAULT_RENDERING_STYLE.landCover },
            },
        });
    });
});
