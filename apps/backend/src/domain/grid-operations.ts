import type { GeoPoint } from './bounding-box';
import { ElevationGrid, type NoDataFill } from './elevation-grid';
import { type GridSpec, samplePosition } from './grid-spec';

/**
 * Bilinear sample of `grid` at `point`. Points between the outermost sample centres and the
 * grid edge are clamped to the edge samples. Returns `undefined` outside the grid's bbox.
 */
export function sampleBilinear(grid: ElevationGrid, point: GeoPoint): number | undefined {
    const { bbox, width, height } = grid.spec;
    if (!bbox.contains(point)) {
        return undefined;
    }
    const x = clamp(((point.lon - bbox.minLon) / bbox.widthDeg) * width - 0.5, 0, width - 1);
    const y = clamp(((bbox.maxLat - point.lat) / bbox.heightDeg) * height - 0.5, 0, height - 1);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, width - 1);
    const y1 = Math.min(y0 + 1, height - 1);
    const tx = x - x0;
    const ty = y - y0;
    const v = grid.values;
    const top = v[y0 * width + x0]! * (1 - tx) + v[y0 * width + x1]! * tx;
    const bottom = v[y1 * width + x0]! * (1 - tx) + v[y1 * width + x1]! * tx;
    return top * (1 - ty) + bottom * ty;
}

/**
 * Merges tile windows into one grid covering `target`. Each target sample is taken from the first
 * window containing it; samples covered by no window are filled according to `fill`.
 */
export function mosaic(windows: readonly ElevationGrid[], target: GridSpec, fill: NoDataFill = 'zero'): ElevationGrid {
    const values = new Float32Array(target.width * target.height).fill(Number.NaN);
    for (let row = 0; row < target.height; row++) {
        for (let col = 0; col < target.width; col++) {
            const point = samplePosition(target, col, row);
            for (const window of windows) {
                const value = sampleBilinear(window, point);
                if (value !== undefined) {
                    values[row * target.width + col] = value;
                    break;
                }
            }
        }
    }
    const filled = fillNoData(values, target.width, target.height, Number.NaN, fill);
    const inheritedFill = windows.some((w) => w.noDataFill === 'nearest') ? 'nearest' : fill;
    return new ElevationGrid(target, filled, inheritedFill);
}

/** Bilinear resampling of `source` onto `target` (which should lie within the source bbox). */
export function resampleGrid(source: ElevationGrid, target: GridSpec): ElevationGrid {
    return mosaic([source], target, source.noDataFill);
}

/**
 * Returns a copy of `values` in which every `noDataValue` (NaN allowed) is replaced:
 * `zero` → 0 m, `nearest` → value of the closest valid sample (4-neighbourhood flood fill;
 * falls back to 0 m if the grid has no valid sample at all).
 */
export function fillNoData(values: Float32Array, width: number, height: number, noDataValue: number, strategy: NoDataFill): Float32Array {
    const isNoData = Number.isNaN(noDataValue)
        ? (v: number): boolean => Number.isNaN(v)
        : (v: number): boolean => v === noDataValue || Number.isNaN(v);
    const result = Float32Array.from(values);
    if (strategy === 'zero') {
        return result.map((v) => (isNoData(v) ? 0 : v));
    }

    const queue: number[] = [];
    const known = new Uint8Array(result.length);
    result.forEach((v, i) => {
        if (!isNoData(v)) {
            known[i] = 1;
            queue.push(i);
        }
    });
    if (queue.length === 0) {
        return result.fill(0);
    }
    for (let head = 0; head < queue.length; head++) {
        const i = queue[head]!;
        const col = i % width;
        const neighbours = [col > 0 ? i - 1 : -1, col < width - 1 ? i + 1 : -1, i - width, i + width];
        for (const n of neighbours) {
            if (n >= 0 && n < width * height && known[n] === 0) {
                known[n] = 1;
                result[n] = result[i]!;
                queue.push(n);
            }
        }
    }
    return result;
}

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);
