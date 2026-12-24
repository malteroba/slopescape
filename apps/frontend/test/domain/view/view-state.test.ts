import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { constrainView, initialViewFor, isViewWithin, terrainDiagonal } from '@/domain/view/view-state';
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

describe('constrainView (FR-CAM-008)', () => {
    const bounds = { min: { x: -1000, y: 500, z: -1000 }, max: { x: 1000, y: 2000, z: 1000 } };

    it('keeps a view whose target is inside the bounds', () => {
        const view = { cameraPosition: { x: 300, y: 2500, z: 300 }, target: { x: 900, y: 1000, z: -900 } };
        expect(constrainView(view, bounds)).toBe(view);
    });

    it('moves target and camera back by the same offset', () => {
        const view = { cameraPosition: { x: 1200, y: 2600, z: 0 }, target: { x: 1500, y: 100, z: -1100 } };
        expect(constrainView(view, bounds)).toEqual({
            cameraPosition: { x: 700, y: 3000, z: 100 },
            target: { x: 1000, y: 500, z: -1000 },
        });
    });
});
