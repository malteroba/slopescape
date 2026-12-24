import { describe, expect, it } from 'vitest';
import { simplifyOutlines, traceOutlines } from '@/domain/geometry/mask-outline';
import { ringArea, signedArea } from '@/domain/geometry/polygon-2d';
import type { Point2 } from '@/domain/shared/point';

const ISO = 0.5;

/** A mask from rows of `#` (inside) and `.`, one metre per grid point. */
function mask(rows: string[]): [{ nx: number; nz: number; x: (i: number) => number; z: (j: number) => number }, Float32Array] {
    const values = Float32Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0));
    return [{ nx: rows[0]!.length, nz: rows.length, x: (i) => i, z: (j) => j }, values];
}

const anywhere = { maxEdgeM: Infinity, mayJoin: (): boolean => true };

/** A square of `size` metres with a corner every metre, counter-clockwise seen from above. */
function square(size: number, bump = 0): Point2[] {
    const side = Array.from({ length: size }, (_, k) => k);
    return [
        ...side.map((k) => ({ x: 0, z: k })),
        ...side.map((k) => ({ x: k, z: size + (k % 2) * bump })),
        ...side.map((k) => ({ x: size, z: size - k })),
        ...side.map((k) => ({ x: size - k, z: 0 })),
    ];
}

describe('traceOutlines', () => {
    it('runs counter-clockwise around areas and clockwise around holes', () => {
        const rings = traceOutlines(...mask(['.......', '.#####.', '.#...#.', '.#...#.', '.#####.', '.......']), ISO);

        expect(rings).toHaveLength(2);
        const [outer, hole] = rings.sort((a, b) => ringArea(b) - ringArea(a));
        expect(signedArea(outer!)).toBeLessThan(0);
        expect(signedArea(hole!)).toBeGreaterThan(0);
    });

    it('keeps corners touching diagonally apart if the middle lies outside', () => {
        expect(traceOutlines(...mask(['....', '.#..', '..#.', '....']), 0.6)).toHaveLength(2);
    });

    it('joins corners touching diagonally if the middle lies inside', () => {
        expect(traceOutlines(...mask(['....', '.#..', '..#.', '....']), 0.4)).toHaveLength(1);
    });

    it('finds nothing in an empty mask', () => {
        expect(traceOutlines(...mask(['...', '...', '...']), ISO)).toEqual([]);
    });
});

describe('simplifyOutlines', () => {
    it('drops the corners along straight and slightly uneven sides', () => {
        const [ring] = simplifyOutlines([square(20, 0.5)], { ...anywhere, maxAreaM2: 8 });

        expect(ring!.length).toBeLessThan(20);
        expect(ringArea(ring!)).toBeGreaterThan(0.9 * 400);
        expect(ringArea(ring!)).toBeLessThan(1.05 * 400);
    });

    it('makes no edges longer than the limit', () => {
        const [ring] = simplifyOutlines([square(20)], { ...anywhere, maxAreaM2: 8, maxEdgeM: 5 });

        ring!.forEach((a, k) => {
            const b = ring![(k + 1) % ring!.length]!;
            expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThanOrEqual(5);
        });
    });

    it('keeps corners whose neighbours may not be joined', () => {
        const ring = square(5);

        expect(simplifyOutlines([ring], { ...anywhere, maxAreaM2: 8, mayJoin: () => false })).toEqual([ring]);
    });

    it('does not cut across another ring', () => {
        // the notch in the lower side could go, but a hole reaches into the corner next to it
        const outer = [
            { x: 0, z: 0 },
            { x: 0, z: 20 },
            { x: 10, z: 24 },
            { x: 20, z: 20 },
            { x: 20, z: 0 },
        ];
        const hole = [
            { x: 9, z: 18 },
            { x: 10, z: 22 },
            { x: 11, z: 18 },
        ];
        const corner = { x: 10, z: 24 };
        const options = { ...anywhere, maxAreaM2: 50 };
        const larger = outer.map((p) => ({ x: p.x * 10, z: p.z < 24 ? p.z * 10 : 204 }));
        const largerHole = hole.map((p) => ({ x: p.x * 10, z: p.z === 22 ? 202 : p.z * 10 }));

        expect(simplifyOutlines([outer, hole], options)[0]).toContainEqual(corner);
        expect(simplifyOutlines([larger], { ...options, maxAreaM2: 500 })[0]).toHaveLength(4);
        expect(simplifyOutlines([larger, largerHole], { ...options, maxAreaM2: 500 })[0]).toHaveLength(5);
    });
});
