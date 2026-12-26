import { describe, expect, it } from 'vitest';
import { SegmentBuilder } from '@/domain/geometry/line-segments';
import type { Vec3 } from '@/domain/shared/geo';

const COLOR = 0x336699;

/** Points every metre from x = 0 to `length` at the heights `y(x)`. */
const lineOver = (length: number, y: (x: number) => number): Vec3[] => Array.from({ length: length + 1 }, (_, x) => ({ x, y: y(x), z: 0 }));

/** x and y of the start of every segment and of the end of the last one. */
function corners(points: readonly Vec3[]): [number, number][] {
    const builder = new SegmentBuilder(2);
    builder.addPolyline(points, COLOR);
    const { positions } = builder.build();
    const result: [number, number][] = [];
    for (let i = 0; i < positions.length; i += 6) result.push([positions[i]!, positions[i + 1]!]);
    if (positions.length > 0) result.push([positions[positions.length - 3]!, positions[positions.length - 2]!]);
    return result;
}

describe('SegmentBuilder', () => {
    it('draws an even slope as one segment', () => {
        expect(corners(lineOver(100, (x) => 1000 + x / 2))).toEqual([
            [0, 1000],
            [100, 1050],
        ]);
    });

    it('keeps the points where the ground bends', () => {
        const ridge = lineOver(100, (x) => 1000 - Math.abs(x - 40));

        expect(corners(ridge)).toEqual([
            [0, 960],
            [40, 1000],
            [100, 940],
        ]);
    });

    it('stays within 2 cm of all points', () => {
        const height = (x: number): number => 1000 + 5 * Math.sin(x / 10);
        const kept = corners(lineOver(200, height));

        expect(kept.length).toBeLessThan(150);
        for (let x = 0; x <= 200; x++) {
            const end = kept.findIndex(([cornerX], i) => i > 0 && cornerX >= x);
            const [[x0, y0], [x1, y1]] = [kept[end - 1]!, kept[end]!];
            const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
            // measured across the line, the distance is at most the vertical one
            const across = Math.abs(y - height(x)) * Math.cos(Math.atan2(y1 - y0, x1 - x0));
            expect(across).toBeLessThanOrEqual(0.0201);
        }
    });

    it('keeps a closed ring and draws nothing for a single point', () => {
        const ring = [
            { x: 0, y: 0, z: 0 },
            { x: 10, y: 0, z: 0 },
            { x: 10, y: 0, z: 10 },
            { x: 0, y: 0, z: 0 },
        ];

        expect(corners(ring)).toHaveLength(4);
        expect(corners(ring.slice(0, 1))).toHaveLength(0);
    });
});
