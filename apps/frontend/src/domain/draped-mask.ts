import type { Point2 } from './feature-layers';
import type { Vec3 } from './geo';
import type { SolidMesh } from './layer-geometry';
import { type Rgb, SolidBuilder, signedArea } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Mask value of the edge of a draped solid. */
const ISO = 0.5;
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

    constructor(bounds: { min: Vec3; max: Vec3 }, cellSize: number) {
        const width = bounds.max.x - bounds.min.x;
        const depth = bounds.max.z - bounds.min.z;
        const size = Math.max(cellSize, Math.max(width, depth) / (MAX_POINTS_PER_SIDE - 1));
        this.nx = Math.max(2, Math.round(width / size) + 1);
        this.nz = Math.max(2, Math.round(depth / size) + 1);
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
                const j0 = Math.max(first, Math.ceil((Math.min(a.z, b.z) - this.min.z) / this.dz));
                const j1 = Math.min(last, Math.floor((Math.max(a.z, b.z) - this.min.z) / this.dz));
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
}

/** Look of a draped solid; heights in scene units above the terrain. */
export interface DrapedSurface {
    /** Height of the surface at the grid point `i`, `j` inside the mask. */
    height(i: number, j: number): number;
    /** Height at the edge, where the surface meets its walls. */
    edgeHeight: number;
    /** Walls reach this far below the ground so that they do not float on slopes. */
    foundation: number;
    color: Rgb;
    /** Brightness factor of the surface in the cell `i`, `j`. */
    shade(i: number, j: number): number;
    /** Brightness factor of the walls. */
    wallShade: number;
}

/**
 * Traces the mask (values ≥ `ISO` are inside) with marching squares into one closed low-poly solid: a surface
 * following the terrain, with walls down into the ground along the edges. Closes the solid at the region border;
 * changes `values`.
 */
export function buildDrapedSolid(mask: MaskGrid, values: Float32Array, model: TerrainModel, surface: DrapedSurface): SolidMesh {
    const { nx, nz } = mask;
    for (let i = 0; i < nx; i++) {
        values[i] = 0;
        values[(nz - 1) * nx + i] = 0;
    }
    for (let j = 0; j < nz; j++) {
        values[j * nx] = 0;
        values[j * nx + nx - 1] = 0;
    }
    for (let k = 0; k < values.length; k++) {
        const value = values[k]!;
        if (Math.abs(value - ISO) < MIN_ISO_DISTANCE) values[k] = value >= ISO ? ISO + MIN_ISO_DISTANCE : ISO - MIN_ISO_DISTANCE;
    }
    return new DrapedBuilder(mask, values, model, surface).build();
}

type Vertex = readonly [number, number, number];

interface CellVertex {
    point: Vertex;
    /** On the edge (between grid points) rather than a grid point inside. */
    edge: boolean;
}

class DrapedBuilder {
    private readonly builder = new SolidBuilder();
    /** Float64 so that every cell sharing a grid point gets exactly the same height. */
    private readonly ground: Float64Array;

    constructor(
        private readonly mask: MaskGrid,
        private readonly values: Float32Array,
        private readonly model: TerrainModel,
        private readonly surface: DrapedSurface
    ) {
        this.ground = new Float64Array(mask.nx * mask.nz).fill(NaN);
    }

    build(): SolidMesh {
        const { nx, nz } = this.mask;
        for (let j = 0; j + 1 < nz; j++) {
            for (let i = 0; i + 1 < nx; i++) this.addCell(i, j);
        }
        return this.builder.build();
    }

    private addCell(i: number, j: number): void {
        const corners = [j * this.mask.nx + i, j * this.mask.nx + i + 1, (j + 1) * this.mask.nx + i + 1, (j + 1) * this.mask.nx + i];
        const inside = corners.map((index) => this.values[index]! >= ISO);
        if (!inside.some(Boolean)) return;
        // walk round the cell, collecting the corners inside and the edge crossings
        const walk: CellVertex[] = [];
        for (let k = 0; k < 4; k++) {
            const a = corners[k]!;
            const b = corners[(k + 1) % 4]!;
            if (inside[k]) walk.push({ point: this.surfacePoint(a), edge: false });
            if (inside[k] !== inside[(k + 1) % 4]) walk.push({ point: this.edgePoint(a, b), edge: true });
        }
        const saddle = inside[0] === inside[2] && inside[1] === inside[3] && inside[0] !== inside[1];
        const centre = corners.reduce((sum, index) => sum + this.values[index]!, 0) / 4;
        // a saddle with a low centre is two separate corners: split the hexagon of the walk into triangles
        let polygons = [walk];
        if (saddle && centre < ISO) {
            polygons = walk[0]!.edge ? [walk.slice(0, 3), walk.slice(3)] : [[walk[5]!, walk[0]!, walk[1]!], walk.slice(2, 5)];
        }
        const shade = this.surface.shade(i, j);
        for (const polygon of polygons) this.addPolygon(polygon, shade);
    }

    private addPolygon(polygon: readonly CellVertex[], shade: number): void {
        const top = scale(this.surface.color, shade);
        const [first, ...rest] = polygon;
        for (let k = 0; k + 1 < rest.length; k++) {
            let [b, c] = [rest[k]!.point, rest[k + 1]!.point];
            if (signedArea([xz(first!.point), xz(b), xz(c)]) > 0) [b, c] = [c, b];
            this.builder.addTriangle(first!.point, b, c, top);
        }
        const centroid = polygon.reduce((sum, v) => ({ x: sum.x + v.point[0] / polygon.length, z: sum.z + v.point[2] / polygon.length }), {
            x: 0,
            z: 0,
        });
        polygon.forEach((a, k) => {
            const b = polygon[(k + 1) % polygon.length]!;
            if (a.edge && b.edge) this.addEdge(a.point, b.point, centroid);
        });
    }

    /** Wall under the edge. */
    private addEdge(a: Vertex, b: Vertex, centroid: Point2): void {
        const dx = b[0] - a[0];
        const dz = b[2] - a[2];
        const mid = { x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2 };
        // the wall a → b faces (-dz, dx); turn it away from the polygon
        if (-dz * (mid.x - centroid.x) + dx * (mid.z - centroid.z) < 0) [a, b] = [b, a];
        const groundA = terrainHeightAt(this.model, a[0], a[2]) - this.surface.foundation;
        const groundB = terrainHeightAt(this.model, b[0], b[2]) - this.surface.foundation;
        const wall = scale(this.surface.color, this.surface.wallShade);
        const aBottom = [a[0], groundA, a[2]];
        const bBottom = [b[0], groundB, b[2]];
        this.builder.addTriangle(aBottom, bBottom, b, wall);
        this.builder.addTriangle(aBottom, b, a, wall);
    }

    /** Grid point inside the mask. */
    private surfacePoint(index: number): Vertex {
        const i = index % this.mask.nx;
        const j = (index - i) / this.mask.nx;
        return [this.mask.x(i), this.groundAt(index) + this.surface.height(i, j), this.mask.z(j)];
    }

    /** Edge crossing between two grid points; computed the same way from both neighbouring cells. */
    private edgePoint(a: number, b: number): Vertex {
        const [low, high] = a < b ? [a, b] : [b, a];
        const t = (ISO - this.values[low]!) / (this.values[high]! - this.values[low]!);
        const nx = this.mask.nx;
        const x = this.mask.x(low % nx) + t * (this.mask.x(high % nx) - this.mask.x(low % nx));
        const z = this.mask.z(Math.floor(low / nx)) + t * (this.mask.z(Math.floor(high / nx)) - this.mask.z(Math.floor(low / nx)));
        return [x, terrainHeightAt(this.model, x, z) + this.surface.edgeHeight, z];
    }

    private groundAt(index: number): number {
        let ground = this.ground[index]!;
        if (Number.isNaN(ground)) {
            const i = index % this.mask.nx;
            ground = terrainHeightAt(this.model, this.mask.x(i), this.mask.z((index - i) / this.mask.nx));
            this.ground[index] = ground;
        }
        return ground;
    }
}

const xz = (v: Vertex): Point2 => ({ x: v[0], z: v[2] });

const scale = (rgb: Rgb, factor: number): Rgb => [Math.min(rgb[0] * factor, 1), Math.min(rgb[1] * factor, 1), Math.min(rgb[2] * factor, 1)];

function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq === 0 ? 0 : Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq, 0), 1);
    return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/** Deterministic pseudo-random number in [0, 1) for integer inputs, e.g. grid indices. */
export function gridHash(a: number, b: number, c: number): number {
    let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
