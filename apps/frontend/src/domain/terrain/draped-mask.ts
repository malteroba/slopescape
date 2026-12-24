import { ISO, type MaskGrid, keepOffIso } from '@/domain/geometry/mask-grid';
import { signedArea } from '@/domain/geometry/polygon-2d';
import { IndexedSolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import { type Rgb, shaded } from '@/domain/shared/color';
import type { Point2 } from '@/domain/shared/point';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Look of a draped solid; heights in scene units above the terrain. */
export interface DrapedSurface {
    /** Height of the surface at the grid point `i`, `j` inside the mask. */
    height(i: number, j: number): number;
    /** Height at the edge, where the surface meets its walls. */
    edgeHeight: number;
    /** Walls reach this far below the ground so that they do not float on slopes. */
    foundation: number;
    color: Rgb;
    /** Brightness factor of the surface at the grid point `i`, `j`; edge points take the mean of their two. */
    shade(i: number, j: number): number;
    /** Brightness factor of the walls. */
    wallShade: number;
}

/**
 * Traces the mask (values ≥ `ISO` are inside) with marching squares into one closed low-poly solid: a surface
 * following the terrain, with walls down into the ground along the edges. Closes the solid at the region border;
 * changes `values`. The mesh is indexed: every grid and edge point is stored once for all triangles around it.
 */
export function buildDrapedSolid(mask: MaskGrid, values: Float32Array, model: TerrainModel, surface: DrapedSurface): SolidMesh {
    mask.clearBorder(values);
    keepOffIso(values);
    return new DrapedBuilder(mask, values, model, surface).build();
}

type Vertex = readonly [number, number, number];

interface CellVertex {
    point: Vertex;
    /** Index of the point in the mesh. */
    id: number;
    /** On the edge (between grid points) rather than a grid point inside. */
    edge: boolean;
    /** Grid point index, or for an edge point the key of its grid edge. */
    key: number;
}

class DrapedBuilder {
    private readonly builder = new IndexedSolidBuilder();
    /** Float64 so that every cell sharing a grid point gets exactly the same height. */
    private readonly ground: Float64Array;
    private readonly wall: Rgb;
    /** Mesh index of every surface point, by grid point or edge key. */
    private readonly surfaceIds = new Map<number, number>();
    private readonly edgeIds = new Map<number, number>();
    /** Mesh indices of the top and bottom of the wall under every edge point. */
    private readonly wallIds = new Map<number, readonly [number, number]>();

    constructor(
        private readonly mask: MaskGrid,
        private readonly values: Float32Array,
        private readonly model: TerrainModel,
        private readonly surface: DrapedSurface
    ) {
        this.ground = new Float64Array(mask.nx * mask.nz).fill(NaN);
        this.wall = shaded(surface.color, surface.wallShade);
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
            if (inside[k]) walk.push(this.surfaceVertex(a));
            if (inside[k] !== inside[(k + 1) % 4]) walk.push(this.edgeVertex(a, b));
        }
        const saddle = inside[0] === inside[2] && inside[1] === inside[3] && inside[0] !== inside[1];
        const centre = corners.reduce((sum, index) => sum + this.values[index]!, 0) / 4;
        // a saddle with a low centre is two separate corners: split the hexagon of the walk into triangles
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

    /** Wall under the edge; neighbouring walls share their top and bottom points. */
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
            const bottom = terrainHeightAt(this.model, x, z) - this.surface.foundation;
            ids = [this.builder.vertex([x, y, z], this.wall), this.builder.vertex([x, bottom, z], this.wall)];
            this.wallIds.set(edge.key, ids);
        }
        return ids;
    }

    /** Grid point inside the mask. */
    private surfaceVertex(index: number): CellVertex {
        const i = index % this.mask.nx;
        const j = (index - i) / this.mask.nx;
        const point: Vertex = [this.mask.x(i), this.groundAt(index) + this.surface.height(i, j), this.mask.z(j)];
        let id = this.surfaceIds.get(index);
        if (id === undefined) {
            id = this.builder.vertex(point, shaded(this.surface.color, this.shade(index)));
            this.surfaceIds.set(index, id);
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
        const point: Vertex = [x, terrainHeightAt(this.model, x, z) + this.surface.edgeHeight, z];
        let id = this.edgeIds.get(key);
        if (id === undefined) {
            id = this.builder.vertex(point, shaded(this.surface.color, (this.shade(low) + this.shade(high)) / 2));
            this.edgeIds.set(key, id);
        }
        return { point, id, edge: true, key };
    }

    private shade(index: number): number {
        const i = index % this.mask.nx;
        return this.surface.shade(i, (index - i) / this.mask.nx);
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
