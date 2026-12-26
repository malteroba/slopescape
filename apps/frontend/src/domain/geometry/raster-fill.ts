import type { Point2 } from '@/domain/shared/point';

/** Sets the samples of a `width × height` raster that lie inside the rings (even-odd, in samples) to `value`. */
export function fillEvenOdd(target: Uint8Array, width: number, height: number, rings: readonly (readonly Point2[])[], value: number): void {
    const crossings = new Map<number, number[]>();
    for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i]!;
            const b = ring[(i + 1) % ring.length]!;
            // half-open in z, so that a corner between two edges counts once
            const from = Math.max(0, Math.ceil(Math.min(a.z, b.z)));
            const to = Math.min(height, Math.ceil(Math.max(a.z, b.z)));
            for (let row = from; row < to; row++) {
                const x = a.x + ((row - a.z) / (b.z - a.z)) * (b.x - a.x);
                const xs = crossings.get(row);
                if (xs) xs.push(x);
                else crossings.set(row, [x]);
            }
        }
    }
    for (const [row, xs] of crossings) {
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const from = Math.max(0, Math.ceil(xs[k]!));
            const to = Math.min(width, Math.ceil(xs[k + 1]!));
            if (from < to) target.fill(value, row * width + from, row * width + to);
        }
    }
}
