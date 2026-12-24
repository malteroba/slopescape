import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { intersectTerrain } from '@/domain/terrain/terrain-raycast';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('intersectTerrain', () => {
    // 3 × 2 ramp: north row 1000/1100/1200, south row 1300/1400/1500
    const model = buildTerrainModel(rampGrid(bbox, 3, 2), new HypsometricPalette());
    const { min, max } = model.bounds;
    const midX = (min.x + max.x) / 2;
    const midZ = (min.z + max.z) / 2;

    it('hits the surface straight below', () => {
        const hit = intersectTerrain(model, { x: midX, y: 5000, z: midZ }, { x: 0, y: -1, z: 0 });

        expect(hit?.x).toBeCloseTo(midX, 3);
        expect(hit?.y).toBeCloseTo(1250, 1);
        expect(hit?.z).toBeCloseTo(midZ, 3);
    });

    it('lies on the surface for an oblique ray', () => {
        const origin = { x: max.x + 3000, y: 4000, z: max.z + 3000 };
        const hit = intersectTerrain(model, origin, { x: midX - origin.x, y: 1250 - origin.y, z: midZ - origin.z });

        expect(hit).toBeDefined();
        expect(hit!.y).toBeCloseTo(terrainHeightAt(model, hit!.x, hit!.z), 1);
    });

    it('misses when looking at the sky or past the terrain', () => {
        expect(intersectTerrain(model, { x: midX, y: 5000, z: midZ }, { x: 1, y: 0.1, z: 0 })).toBeUndefined();
        expect(intersectTerrain(model, { x: max.x + 1000, y: 5000, z: midZ }, { x: 0, y: -1, z: 0 })).toBeUndefined();
    });
});
