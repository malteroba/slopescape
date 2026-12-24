import { describe, expect, it } from 'vitest';
import { RockLayer } from '@/application/layers/rock-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeCliffRepository, FakeLandCoverRepository, fakeRegionData } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const grid: ElevationGrid = {
    bbox,
    width: 3,
    height: 3,
    values: new Float32Array(9).fill(1500),
    minElevation: 1500,
    maxElevation: 1500,
};
const model = buildTerrainModel(grid, new HypsometricPalette());

function repositories(): { landCover: FakeLandCoverRepository; cliffs: FakeCliffRepository } {
    const landCover = new FakeLandCoverRepository();
    landCover.result = {
        attribution: '© OpenStreetMap contributors',
        features: [
            {
                id: 'way/1',
                type: 'area',
                kind: 'scree',
                rings: [
                    [
                        { lon: 9.88, lat: 47.3 },
                        { lon: 9.881, lat: 47.3 },
                        { lon: 9.881, lat: 47.301 },
                        { lon: 9.88, lat: 47.301 },
                    ],
                ],
            },
        ],
    };
    const cliffs = new FakeCliffRepository();
    cliffs.result = {
        attribution: '© OpenStreetMap contributors',
        cliffs: [
            {
                id: 'way/2',
                line: [
                    { lon: 9.885, lat: 47.3 },
                    { lon: 9.886, lat: 47.3 },
                ],
            },
        ],
    };
    return { landCover, cliffs };
}

describe('RockLayer (FR-FEAT-012)', () => {
    it('builds cliff faces as solids and boulders as small objects', async () => {
        const { landCover, cliffs } = repositories();

        const loaded = await new RockLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landCover, cliffs }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(landCover.requests).toEqual([bbox]);
        expect(cliffs.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.lines).toEqual([]);
        expect(geometry.surfaces).toEqual([]);
        expect(geometry.solids).toHaveLength(1);
        expect(geometry.solids[0]!.positions.length).toBeGreaterThan(0);
        expect(geometry.smallObjects.length).toBeGreaterThan(0);
    });

    it('still shows the boulders when the cliffs cannot be loaded', async () => {
        const { landCover, cliffs } = repositories();
        cliffs.failWith = new Error('down');

        const geometry = buildLayerGeometry(
            (await new RockLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landCover, cliffs }))).build,
            model
        );

        expect(geometry.smallObjects.length).toBeGreaterThan(0);
        expect(geometry.solids[0]!.positions).toHaveLength(0);
    });

    it('fails without land cover', async () => {
        const { landCover, cliffs } = repositories();
        landCover.failWith = new Error('down');

        await expect(new RockLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landCover, cliffs }))).rejects.toThrow('down');
    });
});
