import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor, isViewWithin, terrainDiagonal } from '@/domain/view-state';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const target = { x: 0, y: 1000, z: 0 };

describe('isViewWithin (FR-CAM-007)', () => {
    it('accepts the initial view', () => {
        expect(isViewWithin(initialViewFor(model), model)).toBe(true);
    });

    it('rejects a target outside the terrain', () => {
        const view = { cameraPosition: { x: 0, y: 3000, z: 0 }, target: { x: 1e7, y: 0, z: 0 } };
        expect(isViewWithin(view, model)).toBe(false);
    });

    it('rejects non-finite values', () => {
        expect(isViewWithin({ cameraPosition: { x: Number.NaN, y: 3000, z: 0 }, target }, model)).toBe(false);
    });

    it('rejects a camera too far away or on the target', () => {
        const far = { x: 0, y: 1000 + 3 * terrainDiagonal(model), z: 0 };
        expect(isViewWithin({ cameraPosition: far, target }, model)).toBe(false);
        expect(isViewWithin({ cameraPosition: target, target }, model)).toBe(false);
    });
});
