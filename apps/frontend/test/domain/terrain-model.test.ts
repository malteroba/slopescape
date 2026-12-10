import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { LocalProjection } from '@/domain/local-projection';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('LocalProjection', () => {
    const projection = new LocalProjection({ lon: 9.885, lat: 47.3075 });

    it('maps the origin to (0, elevation, 0)', () => {
        expect(projection.toLocal({ lon: 9.885, lat: 47.3075 }, 1500)).toEqual({ x: 0, y: 1500, z: -0 });
    });

    it('uses x = east and z = south', () => {
        const north = projection.toLocal({ lon: 9.885, lat: 47.3175 }, 0);
        const east = projection.toLocal({ lon: 9.895, lat: 47.3075 }, 0);

        expect(north.z).toBeCloseTo(-1112, 0);
        expect(east.x).toBeCloseTo(754, 0);
    });
});

describe('HypsometricPalette', () => {
    const palette = new HypsometricPalette([
        { elevation: 0, color: [0, 0, 0] },
        { elevation: 100, color: [1, 1, 1] },
    ]);

    it('clamps outside the stops and interpolates between them', () => {
        expect(palette.colorAt(-50)).toEqual([0, 0, 0]);
        expect(palette.colorAt(500)).toEqual([1, 1, 1]);
        expect(palette.colorAt(25)).toEqual([0.25, 0.25, 0.25]);
    });
});

describe('buildTerrainModel', () => {
    const model = buildTerrainModel(rampGrid(bbox, 3, 2), new HypsometricPalette(), 2);

    it('creates one vertex per sample and two triangles per cell', () => {
        expect(model.positions).toHaveLength(3 * 2 * 3);
        expect(model.colors).toHaveLength(3 * 2 * 3);
        expect(model.uvs).toHaveLength(3 * 2 * 2);
        expect(model.indices).toHaveLength(2 * 1 * 6);
    });

    it('applies vertical exaggeration and orients rows north to south', () => {
        expect(model.positions[1]).toBe(2000);
        expect(model.positions[2]).toBeLessThan(0);
        expect(model.positions[3 * 3 + 2]).toBeGreaterThan(0);
        expect(model.bounds.max.y).toBe(3000);
    });

    it('derives an initial view south of and above the terrain centre', () => {
        const view = initialViewFor(model);

        expect(view.cameraPosition.z).toBeGreaterThan(view.target.z);
        expect(view.cameraPosition.y).toBeGreaterThan(model.bounds.max.y);
    });
});
