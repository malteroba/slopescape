import type { Point2 } from './feature-layers';
import { type ForestClearings, forestAisles } from './forest-aisles';
import type { Vec3 } from './geo';
import type { LandCoverFeature } from './land-cover';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { signedArea } from './polygon-2d';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from './rendering-style';
import { hexToRgb } from './ski-feature-style';
import { IndexedSolidBuilder, type Rgb } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Mask value of the forest edge. */
const ISO = 0.5;
/**
 * Smallest distance of a mask value from `ISO`. The blurred mask often hits `ISO` exactly; the edge would then run
 * through a grid point and leave a vertical sliver between canopy and edge height there.
 */
const MIN_ISO_DISTANCE = 0.05;
/** Caps the mask grid for large regions; `cellSize` grows instead. */
const MAX_POINTS_PER_SIDE = 1024;
/**
 * Smallest width of an aisle in the mask, in cells. Above one cell every grid row or column crossing the aisle has a
 * point inside it, so the aisle stays continuous wherever its line runs.
 */
const MIN_AISLE_CELLS = 1.2;
/** Canopy height at the forest edge as a fraction of `canopyHeight`; the canopy rounds off towards its edge. */
const EDGE_HEIGHT_FACTOR = 0.7;
/** Edge walls reach this far below the ground so that they do not float on slopes. */
const FOUNDATION_M = 1;
const WALL_SHADE = 0.8;
type ForestRenderingStyle = Pick<RenderingStyle, 'forest' | 'pistes' | 'buildings'>;

/**
 * Forests as one low-poly solid (FR-FEAT-005): a closed canopy following the terrain, with walls down to the ground
 * along the edges. Runs, lifts and buildings cut clearings. The forest areas are rasterised to a
 * mask, smoothed, and traced at `ISO` with marching squares. Heights are true metres above the (exaggerated)
 * terrain; the result is deterministic.
 */
export function buildForest(
    landCover: readonly LandCoverFeature[],
    clearings: ForestClearings,
    model: TerrainModel,
    style: ForestRenderingStyle = DEFAULT_RENDERING_STYLE
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const toLocal = (ring: readonly { lon: number; lat: number }[]): Point2[] =>
        ring.map((point) => {
            const { x, z } = projection.toLocal(point, 0);
            return { x, z };
        });
    const forests = landCover.flatMap((feature) => (feature.type === 'area' && feature.kind === 'forest' ? [feature] : []));
    if (forests.length === 0) return new IndexedSolidBuilder().build();

    const mask = new MaskGrid(model.bounds, style.forest.cellSize);
    const forest = mask.layer(0);
    for (const feature of forests) mask.fill(forest, feature.rings.map(toLocal), 1);
    mask.blur(forest);

    const open = mask.layer(1);
    for (const aisle of forestAisles(clearings, projection, style)) {
        if (aisle.type === 'area') mask.fill(open, aisle.rings, 0);
        else mask.clearAround(open, aisle.line, aisle.halfWidthM, aisle.closed);
    }
    for (let k = 0; k < forest.length; k++) forest[k] = Math.min(forest[k]!, open[k]!);
    mask.clearBorder(forest);
    mask.removeSmallPatches(forest, ISO, style.forest.minPatchAreaM2);
    for (let k = 0; k < forest.length; k++) {
        const value = forest[k]!;
        if (Math.abs(value - ISO) < MIN_ISO_DISTANCE) forest[k] = value >= ISO ? ISO + MIN_ISO_DISTANCE : ISO - MIN_ISO_DISTANCE;
    }

    return new ForestBuilder(mask, forest, model, style.forest).build();
}

/** Values at grid points spanning the terrain bounds; `i` runs east, `j` south. */
class MaskGrid {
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
        const crossings: number[][] = Array.from({ length: this.nz }, () => []);
        for (const ring of rings) {
            for (let k = 0; k < ring.length; k++) {
                const a = ring[k]!;
                const b = ring[(k + 1) % ring.length]!;
                if (a.z === b.z) continue;
                const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - this.min.z) / this.dz));
                const j1 = Math.min(this.nz - 1, Math.floor((Math.max(a.z, b.z) - this.min.z) / this.dz));
                for (let j = j0; j <= j1; j++) {
                    const z = this.z(j);
                    // half-open, so that a vertex on the row counts once
                    if (a.z <= z === b.z <= z) continue;
                    crossings[j]!.push(a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z));
                }
            }
        }
        crossings.forEach((xs, j) => {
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
     * at `radius` even between grid points. The band is at least `MIN_AISLE_CELLS` cells wide: a narrower one could
     * miss every grid point and vanish, depending on where the line runs between them.
     */
    clearAround(values: Float32Array, line: readonly Point2[], bandRadius: number, closed: boolean): void {
        const radius = Math.max(bandRadius, (MIN_AISLE_CELLS * this.cellSize) / 2);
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

    /** Closes the canopy at the region border. */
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

type Vertex = readonly [number, number, number];

interface CellVertex {
    point: Vertex;
    /** Index of the point in the mesh. */
    id: number;
    /** On the forest edge (between grid points) rather than a grid point inside the forest. */
    edge: boolean;
    /** Grid point index, or for an edge point the key of its grid edge (`edgeKey`). */
    key: number;
}

/**
 * Traces the mask with marching squares into canopy and edge walls, as an indexed mesh: every grid point and edge
 * point is stored once and shared by the triangles of all cells around it. Brightness varies per point, so that
 * neighbouring cells can share their corners; flat shading keeps the faceted look.
 */
class ForestBuilder {
    private readonly builder = new IndexedSolidBuilder();
    /** Float64 so that every cell sharing a grid point gets exactly the same height. */
    private readonly ground: Float64Array;
    private readonly canopy: Rgb;
    private readonly wall: Rgb;
    /** Mesh index of every canopy point, by grid point or edge key. */
    private readonly canopyIds = new Map<number, number>();
    private readonly edgeIds = new Map<number, number>();
    /** Mesh indices of the top and bottom of the wall under every edge point. */
    private readonly wallIds = new Map<number, readonly [number, number]>();

    constructor(
        private readonly mask: MaskGrid,
        private readonly values: Float32Array,
        private readonly model: TerrainModel,
        private readonly style: RenderingStyle['forest']
    ) {
        this.ground = new Float64Array(mask.nx * mask.nz).fill(NaN);
        this.canopy = hexToRgb(style.colors.canopy);
        this.wall = scale(this.canopy, WALL_SHADE);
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
            if (inside[k]) walk.push(this.canopyVertex(a));
            if (inside[k] !== inside[(k + 1) % 4]) walk.push(this.edgeVertex(a, b));
        }
        const saddle = inside[0] === inside[2] && inside[1] === inside[3] && inside[0] !== inside[1];
        const centre = corners.reduce((sum, index) => sum + this.values[index]!, 0) / 4;
        // a saddle with a low centre is two separate corners of forest: split the hexagon of the walk into triangles
        let polygons = [walk];
        if (saddle && centre < ISO) {
            polygons = walk[0]!.edge ? [walk.slice(0, 3), walk.slice(3)] : [[walk[5]!, walk[0]!, walk[1]!], walk.slice(2, 5)];
        }
        for (const polygon of polygons) this.addPolygon(polygon);
    }

    private addPolygon(polygon: readonly CellVertex[]): void {
        const [first, ...rest] = polygon;
        for (let k = 0; k + 1 < rest.length; k++) {
            let [b, c] = [rest[k]!, rest[k + 1]!];
            if (signedArea([xz(first!.point), xz(b.point), xz(c.point)]) > 0) [b, c] = [c, b];
            this.builder.triangle(first!.id, b.id, c.id);
        }
        const centroid = polygon.reduce((sum, v) => ({ x: sum.x + v.point[0] / polygon.length, z: sum.z + v.point[2] / polygon.length }), {
            x: 0,
            z: 0,
        });
        polygon.forEach((a, k) => {
            const b = polygon[(k + 1) % polygon.length]!;
            if (a.edge && b.edge) this.addEdge(a, b, centroid);
        });
    }

    /** Wall under the canopy edge; neighbouring walls share their top and bottom points. */
    private addEdge(a: CellVertex, b: CellVertex, centroid: Point2): void {
        const dx = b.point[0] - a.point[0];
        const dz = b.point[2] - a.point[2];
        const mid = { x: (a.point[0] + b.point[0]) / 2, z: (a.point[2] + b.point[2]) / 2 };
        // the wall a → b faces (-dz, dx); turn it away from the polygon
        if (-dz * (mid.x - centroid.x) + dx * (mid.z - centroid.z) < 0) [a, b] = [b, a];
        const [aTop, aBottom] = this.wallPoints(a);
        const [bTop, bBottom] = this.wallPoints(b);
        this.builder.triangle(aBottom, bBottom, bTop);
        this.builder.triangle(aBottom, bTop, aTop);
    }

    private wallPoints(edge: CellVertex): readonly [number, number] {
        let ids = this.wallIds.get(edge.key);
        if (!ids) {
            const [x, y, z] = edge.point;
            const bottom = terrainHeightAt(this.model, x, z) - FOUNDATION_M;
            ids = [this.builder.vertex([x, y, z], this.wall), this.builder.vertex([x, bottom, z], this.wall)];
            this.wallIds.set(edge.key, ids);
        }
        return ids;
    }

    /** Grid point inside the forest: canopy with random bumps. */
    private canopyVertex(index: number): CellVertex {
        const i = index % this.mask.nx;
        const j = (index - i) / this.mask.nx;
        const { canopyHeight, heightVariation } = this.style;
        const top = this.groundAt(index) + canopyHeight * (1 + heightVariation * (2 * hash(i, j, 0) - 1));
        const point: Vertex = [this.mask.x(i), top, this.mask.z(j)];
        let id = this.canopyIds.get(index);
        if (id === undefined) {
            id = this.builder.vertex(point, scale(this.canopy, this.shade(index)));
            this.canopyIds.set(index, id);
        }
        return { point, id, edge: false, key: index };
    }

    /** Edge crossing between two grid points; computed the same way from both neighbouring cells. */
    private edgeVertex(a: number, b: number): CellVertex {
        const [low, high] = a < b ? [a, b] : [b, a];
        const nx = this.mask.nx;
        // a grid edge runs east (high = low + 1) or south (high = low + nx) from its lower point
        const key = low * 2 + (high - low === 1 ? 0 : 1);
        const t = (ISO - this.values[low]!) / (this.values[high]! - this.values[low]!);
        const x = this.mask.x(low % nx) + t * (this.mask.x(high % nx) - this.mask.x(low % nx));
        const z = this.mask.z(Math.floor(low / nx)) + t * (this.mask.z(Math.floor(high / nx)) - this.mask.z(Math.floor(low / nx)));
        const point: Vertex = [x, terrainHeightAt(this.model, x, z) + EDGE_HEIGHT_FACTOR * this.style.canopyHeight, z];
        let id = this.edgeIds.get(key);
        if (id === undefined) {
            id = this.builder.vertex(point, scale(this.canopy, (this.shade(low) + this.shade(high)) / 2));
            this.edgeIds.set(key, id);
        }
        return { point, id, edge: true, key };
    }

    /** Brightness of a grid point, 0.93–1.07. */
    private shade(index: number): number {
        const i = index % this.mask.nx;
        return 0.93 + 0.14 * hash(i, (index - i) / this.mask.nx, 1);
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

/** Deterministic pseudo-random number in [0, 1) for integer inputs. */
function hash(a: number, b: number, c: number): number {
    let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
