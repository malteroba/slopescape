import { describe, expect, it } from 'vitest';
import { tileSolid } from '@/domain/geometry/small-objects';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import { SNOW_FULL_BELOW_DEGREES, SNOW_NONE_ABOVE_DEGREES, withSnow } from '@/domain/map-features/snow';

const mesh: SolidMesh = {
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, 1),
    colors: Float32Array.of(0.2, 0.4, 0.2, 0.2, 0.4, 0.2, 0.2, 0.4, 0.2),
    objectStarts: Uint32Array.of(0),
};

describe('withSnow', () => {
    it('adds snow in the given sRGB colour to the upward faces', () => {
        const snowy = withSnow(mesh, 0.5, 0xffffff);

        expect(snowy.snow).toEqual({
            amount: 0.5,
            color: [1, 1, 1],
            fullBelowDegrees: SNOW_FULL_BELOW_DEGREES,
            noneAboveDegrees: SNOW_NONE_ABOVE_DEGREES,
        });
        expect(snowy.positions).toBe(mesh.positions);
        expect(snowy.colors).toBe(mesh.colors);
    });

    it('leaves the mesh without snow for an amount of 0', () => {
        expect(withSnow(mesh, 0, 0xffffff)).toBe(mesh);
    });

    it('is kept by the small-object tiles', () => {
        const [tile] = tileSolid(withSnow(mesh, 0.7, 0xf4f6f8), 500, { distance: 1000 });

        expect(tile?.mesh.snow?.amount).toBe(0.7);
    });
});
