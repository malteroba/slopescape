import { describe, expect, it } from 'vitest';
import { type BandShape, bandShape } from '@/domain/geometry/band-polygon';
import type { Point2 } from '@/domain/shared/point';

const area = (ring: readonly Point2[]): number =>
    Math.abs(ring.reduce((sum, p, i) => sum + p.z * ring[(i + 1) % ring.length]!.x - p.x * ring[(i + 1) % ring.length]!.z, 0)) / 2;

/** Whether two segments of the ring cross (other than neighbours). */
function selfCrossing(ring: readonly Point2[]): boolean {
    const n = ring.length;
    const cross = (a: Point2, b: Point2, c: Point2): number => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            const [a, b, c, d] = [ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!];
            if (cross(a, b, c) * cross(a, b, d) < -1e-9 && cross(c, d, a) * cross(c, d, b) < -1e-9) return true;
        }
    }
    return false;
}

/** Distance from p to the polyline. */
function distanceTo(p: Point2, line: readonly Point2[]): number {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const length2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
        const t = Math.min(Math.max(((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / length2, 0), 1);
        best = Math.min(best, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.z - (a.z + t * (b.z - a.z))));
    }
    return best;
}

function inRing(p: Point2, ring: readonly Point2[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}

/** Every point within `half` (minus a margin) of the line is filled (but around the flat ends), none further than `half` (plus a margin). */
function expectCoversBand(shape: BandShape, line: readonly Point2[], half: number): void {
    const xs = line.map((p) => p.x);
    const zs = line.map((p) => p.z);
    for (let x = Math.min(...xs) - half; x <= Math.max(...xs) + half; x += 1.3) {
        for (let z = Math.min(...zs) - half; z <= Math.max(...zs) + half; z += 1.3) {
            const p = { x, z };
            const distance = distanceTo(p, line);
            // the ends are flat: leave out the half discs around both ends
            const toEnd = (end: Point2): number => Math.hypot(p.x - end.x, p.z - end.z);
            const nearEnd = Math.min(toEnd(line[0]!), toEnd(line.at(-1)!)) <= distance + 1e-9;
            const filled = shape.fills.some((ring) => inRing(p, ring));
            if (distance < half * 0.97 && !nearEnd) expect(filled, `gap at ${x}, ${z}`).toBe(true);
            if (distance > half * 1.01) expect(filled, `outside at ${x}, ${z}`).toBe(false);
        }
    }
}

describe('bandShape', () => {
    it('is one rectangle around a straight line, outlined all round', () => {
        const shape = bandShape(
            [
                { x: 0, z: 0 },
                { x: 100, z: 0 },
            ],
            20
        );

        expect(shape.fills).toHaveLength(1);
        expect(area(shape.fills[0]!)).toBeCloseTo(2000, 6);
        expect(shape.outlines).toHaveLength(1);
        expect(shape.outlines[0]).toHaveLength(5);
    });

    it('rounds the outer side of a bend in one simple polygon', () => {
        const line = [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
            { x: 100, z: 100 },
        ];
        const shape = bandShape(line, 20);

        expect(shape.fills).toHaveLength(1);
        expect(selfCrossing(shape.fills[0]!)).toBe(false);
        for (const p of shape.fills[0]!) expect(distanceTo(p, line)).toBeCloseTo(10, 6);
        expectCoversBand(shape, line, 10);
    });

    it('cuts off the inner loops of a tight curve sampled densely', () => {
        // a quarter circle of radius 8 m, less than half the width
        const line = Array.from({ length: 20 }, (_, i) => {
            const angle = (i / 19) * (Math.PI / 2);
            return { x: 8 * Math.cos(angle), z: 8 * Math.sin(angle) };
        });
        const shape = bandShape(line, 20);

        expect(shape.fills).toHaveLength(1);
        expect(selfCrossing(shape.fills[0]!)).toBe(false);
        expectCoversBand(shape, line, 10);
    });

    it('fills a real run ending in a short segment, not a degenerate sliver (Obertauern)', () => {
        // 13.567537,47.267513 → 13.566453,47.266608 in local metres around 13.567537,47.267513
        const metresPerDegreeLon = 111_320 * Math.cos((47.267513 * Math.PI) / 180);
        const line = [
            [13.567537, 47.267513],
            [13.567097, 47.267129],
            [13.566642, 47.266761],
            [13.566453, 47.266608],
        ].map(([lon, lat]) => ({ x: (lon! - 13.567537) * metresPerDegreeLon, z: -(lat! - 47.267513) * 111_320 }));
        const shape = bandShape(line, 20);

        for (const ring of shape.fills) expect(selfCrossing(ring)).toBe(false);
        expectCoversBand(shape, line, 10);
    });

    it('leaves no gaps in a hairpin narrower than the width', () => {
        const line = [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
            { x: 103, z: 3 },
            { x: 100, z: 6 },
            { x: 0, z: 6 },
        ];
        const shape = bandShape(line, 20);

        for (const ring of shape.fills) expect(selfCrossing(ring)).toBe(false);
        expectCoversBand(shape, line, 10);
    });

    it('leaves the ground inside a loop free', () => {
        const line = [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
            { x: 100, z: 100 },
            { x: 50, z: 100 },
            { x: 50, z: -100 },
        ];
        const shape = bandShape(line, 20);

        expect(shape.fills.length).toBeGreaterThan(1);
        for (const ring of shape.fills) expect(selfCrossing(ring)).toBe(false);
        expectCoversBand(shape, line, 10);
    });

    it('outlines a split band without the flat ends at its joints', () => {
        const line = [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
            { x: 100, z: 100 },
            { x: 50, z: 100 },
            { x: 50, z: -100 },
        ];
        const shape = bandShape(line, 20);

        // every outline point lies on the border of the band
        for (const outline of shape.outlines) for (const p of outline) expect(distanceTo(p, line)).toBeGreaterThan(10 - 1e-6);
    });
});
