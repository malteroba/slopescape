import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { distanceToSegment } from './polygon-2d';

/** Mask value of the edge of what is traced from a mask. */
export const ISO = 0.5;
/**
 * Smallest distance of a mask value from `ISO`. The blurred mask often hits `ISO` exactly; the edge would then run
 * through a grid point and leave a vertical sliver between surface and edge height there.
 */
const MIN_ISO_DISTANCE = 0.05;
/** Caps the mask grid for large regions; the cell size grows instead. */
const MAX_POINTS_PER_SIDE = 1024;

/** Values at grid points spanning the terrain bounds; `i` runs east, `j` south. */
export class MaskGrid {
    readonly nx: number;
    readonly nz: number;
    readonly dx: number;
    readonly dz: number;
    readonly min: Point2;
    readonly max: Point2;

    /** `cellSize` as a target, or exactly `points` per side, e.g. those of the terrain grid. */
    constructor(bounds: { min: Vec3; max: Vec3 }, cellSize: number, points?: { nx: number; nz: number }) {
        const width = bounds.max.x - bounds.min.x;
        const depth = bounds.max.z - bounds.min.z;
        const size = Math.max(cellSize, Math.max(width, depth) / (MAX_POINTS_PER_SIDE - 1));
        this.nx = points?.nx ?? Math.max(2, Math.round(width / size) + 1);
        this.nz = points?.nz ?? Math.max(2, Math.round(depth / size) + 1);
        this.dx = width / (this.nx - 1);
        this.dz = depth / (this.nz - 1);
        this.min = { x: bounds.min.x, z: bounds.min.z };
        this.max = { x: bounds.max.x, z: bounds.max.z };
    }

    get cellSize(): number {
        return Math.max(this.dx, this.dz);
    }

    x(i: number): number {
        return this.min.x + i * this.dx;
    }

    z(j: number): number {
        return this.min.z + j * this.dz;
    }

    layer(value: number): Float32Array {
        return new Float32Array(this.nx * this.nz).fill(value);
    }

    /** Sets the points inside the rings (combined even-odd) to `value`. */
    fill(values: Float32Array, rings: readonly (readonly Point2[])[], value: number): void {
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const ring of rings) {
            for (const p of ring) {
                minZ = Math.min(minZ, p.z);
                maxZ = Math.max(maxZ, p.z);
            }
        }
        const first = Math.max(0, Math.ceil((minZ - this.min.z) / this.dz));
        const last = Math.min(this.nz - 1, Math.floor((maxZ - this.min.z) / this.dz));
        if (last < first) return;
        const crossings: number[][] = Array.from({ length: last - first + 1 }, () => []);
        for (const ring of rings) {
            for (let k = 0; k < ring.length; k++) {
                const a = ring[k]!;
                const b = ring[(k + 1) % ring.length]!;
                if (a.z === b.z) continue;
                // one row more on both sides: rounding could leave out a row through a corner; the check below decides
                const j0 = Math.max(first, Math.ceil((Math.min(a.z, b.z) - this.min.z) / this.dz) - 1);
                const j1 = Math.min(last, Math.floor((Math.max(a.z, b.z) - this.min.z) / this.dz) + 1);
                for (let j = j0; j <= j1; j++) {
                    const z = this.z(j);
                    // half-open, so that a vertex on the row counts once
                    if (a.z <= z === b.z <= z) continue;
                    crossings[j - first]!.push(a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z));
                }
            }
        }
        crossings.forEach((xs, row) => {
            const j = row + first;
            xs.sort((a, b) => a - b);
            for (let k = 0; k + 1 < xs.length; k += 2) {
                const i0 = Math.max(0, Math.ceil((xs[k]! - this.min.x) / this.dx));
                const i1 = Math.min(this.nx - 1, Math.floor((xs[k + 1]! - this.min.x) / this.dx));
                // a span beside the grid gives i1 < i0; a negative end would count from the array's end
                if (i1 >= i0) values.fill(value, j * this.nx + i0, j * this.nx + i1 + 1);
            }
        });
    }

    /**
     * Clears a band of `radius` around a line (or a closed ring), with a soft border, so that the traced edge lies
     * at `radius` even between grid points.
     */
    clearAround(values: Float32Array, line: readonly Point2[], radius: number, closed: boolean): void {
        const reach = radius + this.cellSize / 2;
        const segments = closed ? line.length : line.length - 1;
        for (let k = 0; k < segments; k++) {
            const a = line[k]!;
            const b = line[(k + 1) % line.length]!;
            const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - reach - this.min.x) / this.dx));
            const i1 = Math.min(this.nx - 1, Math.floor((Math.max(a.x, b.x) + reach - this.min.x) / this.dx));
            const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - reach - this.min.z) / this.dz));
            const j1 = Math.min(this.nz - 1, Math.floor((Math.max(a.z, b.z) + reach - this.min.z) / this.dz));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const distance = distanceToSegment({ x: this.x(i), z: this.z(j) }, a, b);
                    if (distance >= reach) continue;
                    const soft = Math.min(Math.max((distance - radius) / this.cellSize + ISO, 0), 1);
                    const index = j * this.nx + i;
                    values[index] = Math.min(values[index]!, soft);
                }
            }
        }
    }

    /** Separable [1, 2, 1] / 4 blur; rounds off the staircase of the rasterised areas. */
    blur(values: Float32Array): void {
        const { nx, nz } = this;
        const copy = Float32Array.from(values);
        for (let j = 0; j < nz; j++) {
            for (let i = 0; i < nx; i++) {
                const row = j * nx;
                values[row + i] = (copy[row + Math.max(i - 1, 0)]! + 2 * copy[row + i]! + copy[row + Math.min(i + 1, nx - 1)]!) / 4;
            }
        }
        copy.set(values);
        for (let j = 0; j < nz; j++) {
            for (let i = 0; i < nx; i++) {
                const up = Math.max(j - 1, 0) * nx;
                const down = Math.min(j + 1, nz - 1) * nx;
                values[j * nx + i] = (copy[up + i]! + 2 * copy[j * nx + i]! + copy[down + i]!) / 4;
            }
        }
    }

    /**
     * Clears connected patches of points at or above `iso` (4-neighbourhood) whose area, one cell per point, is
     * below `minAreaM2`.
     */
    removeSmallPatches(values: Float32Array, iso: number, minAreaM2: number): void {
        const { nx, nz } = this;
        const minPoints = minAreaM2 / (this.dx * this.dz);
        const visited = new Uint8Array(values.length);
        const patch: number[] = [];
        for (let start = 0; start < values.length; start++) {
            if (visited[start] || values[start]! < iso) continue;
            patch.length = 0;
            visited[start] = 1;
            patch.push(start);
            for (let n = 0; n < patch.length; n++) {
                const k = patch[n]!;
                const i = k % nx;
                const j = (k - i) / nx;
                const neighbours = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < nz - 1 ? k + nx : -1];
                for (const m of neighbours) {
                    if (m < 0 || visited[m] || values[m]! < iso) continue;
                    visited[m] = 1;
                    patch.push(m);
                }
            }
            if (patch.length < minPoints) for (const k of patch) values[k] = 0;
        }
    }

    /** Clears the points on the region border, so that what is traced closes there. */
    clearBorder(values: Float32Array): void {
        const { nx, nz } = this;
        for (let i = 0; i < nx; i++) {
            values[i] = 0;
            values[(nz - 1) * nx + i] = 0;
        }
        for (let j = 0; j < nz; j++) {
            values[j * nx] = 0;
            values[j * nx + nx - 1] = 0;
        }
    }
}

/** Moves mask values off `ISO` (`MIN_ISO_DISTANCE`) before the mask is traced. */
export function keepOffIso(values: Float32Array): void {
    for (let k = 0; k < values.length; k++) {
        const value = values[k]!;
        if (Math.abs(value - ISO) < MIN_ISO_DISTANCE) values[k] = value >= ISO ? ISO + MIN_ISO_DISTANCE : ISO - MIN_ISO_DISTANCE;
    }
}
