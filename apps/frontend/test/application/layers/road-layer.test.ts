import { describe, expect, it } from 'vitest';
import { RoadLayer } from '@/application/layers/road-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeRoadRepository, fakeRegionData } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const grid: ElevationGrid = { bbox, width: 3, height: 3, values: new Float32Array(9).fill(1500), minElevation: 1500, maxElevation: 1500 };
const model = buildTerrainModel(grid, new HypsometricPalette());

describe('RoadLayer (FR-FEAT-014)', () => {
    it('loads the roads of the region and builds them as a draped surface', async () => {
        const repository = new FakeRoadRepository();
        repository.result = {
            attribution: '© OpenStreetMap contributors',
            tunnels: [
                {
                    id: 'way/2',
                    roadClass: 'primary',
                    line: [
                        { lon: 9.9, lat: 47.3 },
                        { lon: 9.91, lat: 47.3 },
                    ],
                },
            ],
            roads: [
                {
                    id: 'way/1',
                    roadClass: 'primary',
                    line: [
                        { lon: 9.86, lat: 47.3 },
                        { lon: 9.9, lat: 47.3 },
                    ],
                },
            ],
        };

        const loaded = await new RoadLayer().load(fakeRegionData({ bbox }, { roads: repository }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(repository.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.lines[0]!.positions.length).toBeGreaterThan(0);
        // a ramp, as the ground is level
        expect(geometry.solids.some(({ positions }) => positions.length > 0)).toBe(true);
        expect(geometry.surfaces).toHaveLength(1);
        expect(geometry.surfaces[0]!.positions.length).toBeGreaterThan(0);
    });
});
