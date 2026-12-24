import { describe, expect, it } from 'vitest';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';

const palette = new HypsometricPalette([
    { elevation: 2000, color: [1, 1, 1] },
    { elevation: 1000, color: [0, 0.5, 0] },
]);

describe('HypsometricPalette', () => {
    it('clamps below the lowest and above the highest stop', () => {
        expect(palette.colorAt(500)).toEqual([0, 0.5, 0]);
        expect(palette.colorAt(2500)).toEqual([1, 1, 1]);
    });

    it('interpolates linearly between the stops, sorted by elevation', () => {
        const [r, g, b] = palette.colorAt(1250);
        expect(r).toBeCloseTo(0.25, 6);
        expect(g).toBeCloseTo(0.625, 6);
        expect(b).toBeCloseTo(0.25, 6);
    });

    it('writes the same colour into an array at an offset', () => {
        const out = new Float32Array(6);
        palette.writeColor(1250, out, 3);
        expect(Array.from(out.subarray(0, 3))).toEqual([0, 0, 0]);
        expect(Array.from(out.subarray(3))).toEqual(palette.colorAt(1250).map(Math.fround));
    });

    it('rejects an empty palette', () => {
        expect(() => new HypsometricPalette([])).toThrow();
    });
});
