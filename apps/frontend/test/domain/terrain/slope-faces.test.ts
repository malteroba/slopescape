import { describe, expect, it } from 'vitest';
import { type FaceGrid, calmNormals, slopeFaces, steepness } from '@/domain/terrain/slope-faces';

const SIZE = 21;
const CELL_M = 10;
const middle = 10 * SIZE + 10;

/** A plane that rises by `east` and `south` metres per metre, with bumps of `bumpM` on every other sample. */
function plane(east: number, south: number, bumpM = 0): FaceGrid {
    const elevations = Float32Array.from({ length: SIZE * SIZE }, (_, i) => {
        const [col, row] = [i % SIZE, Math.floor(i / SIZE)];
        return 1000 + (east * col + south * row) * CELL_M + ((col + row) % 2) * bumpM;
    });
    return { elevations, width: SIZE, height: SIZE, cellX: CELL_M, cellZ: CELL_M };
}

const steep = (degrees: number): number => steepness(slopeFaces(plane(Math.tan((degrees * Math.PI) / 180), 0)), middle);

describe('slopeFaces (ADR-0052)', () => {
    it('measures the slope of a plane everywhere, up to its edges', () => {
        const { east, south } = slopeFaces(plane(0.5, -0.25));

        for (const i of [0, middle, SIZE * SIZE - 1]) {
            expect(east[i]).toBeCloseTo(0.5, 2);
            expect(south[i]).toBeCloseTo(-0.25, 2);
        }
    });

    it('ignores the bumps on it', () => {
        expect(slopeFaces(plane(0.5, 0, 4)).east[middle]).toBeCloseTo(0.5, 1);
    });
});

describe('steepness', () => {
    it('grows from gentle to steep slopes', () => {
        expect(steep(25)).toBe(0);
        expect(steep(37)).toBeCloseTo(0.5, 1);
        expect(steep(50)).toBe(1);
    });
});

describe('calmNormals', () => {
    const triangle = [Uint32Array.of(middle, middle + SIZE, middle + SIZE + 1), Uint32Array.of(0, 1, 2)] as const;

    it('points gentle ground the way its slope faces', () => {
        const [x, y, z] = calmNormals(slopeFaces(plane(0.5, 0, 2)), ...triangle);

        expect(Math.hypot(x!, y!, z!)).toBeCloseTo(127, -0.5);
        expect(x! / y!).toBeCloseTo(-0.5, 1);
        expect(z! / y!).toBeCloseTo(0, 1);
    });

    it('leaves steep ground to its facets', () => {
        expect([...calmNormals(slopeFaces(plane(1.5, 0)), ...triangle)].map(Math.abs)).toEqual([0, 0, 0]);
    });
});
