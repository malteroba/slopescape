import earcut from 'earcut';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import { type Region, pointInRing, region, ringArea } from '@/domain/geometry/polygon-2d';
import { type HexColor, hexToRgb } from '@/domain/shared/color';
import type { Point2 } from '@/domain/shared/point';
import { type TerrainModel, cellSplitsNorthWestToSouthEast, terrainHeightAt } from './terrain-model';
import { trianglesInBox } from './triangle-index';

/** Triangles lying on the terrain; overlapping triangles of one surface must not darken each other when `opacity` < 1. */
export interface DrapedSurface {
    /** xyz of every point, each stored once, in the local frame of the terrain. */
    positions: Float32Array;
    /** sRGB colour of every point, rgb in 0–1. */
    colors: Float32Array;
    /** Three point indices per triangle, counter-clockwise seen from above. */
    indices: Uint32Array;
    opacity: number;
    /** Border of the surface, drawn right after it, so later surfaces cover it too. */
    outline?: FeatureLayer;
}

/** Drops the closing point of a ring. */
export function openRing(points: Point2[]): Point2[] {
    const first = points[0];
    const last = points[points.length - 1];
    return first && last && points.length > 1 && first.x === last.x && first.z === last.z ? points.slice(0, -1) : points;
}

/**
 * Rebuilds polygons from flat rings (the import loses the grouping): a ring inside an even number of other rings
 * is an outer ring, otherwise a hole of the smallest outer ring containing it.
 */
export function groupRings(rings: readonly Point2[][]): Region[] {
    const depth = rings.map((ring, i) => rings.filter((other, j) => j !== i && pointInRing(ring[0]!, other)).length);
    const polygons = rings.filter((_, i) => depth[i]! % 2 === 0).map((outer) => ({ ...region(outer), area: ringArea(outer) }));
    rings.forEach((ring, i) => {
        if (depth[i]! % 2 === 0) return;
        const owner = polygons
            .filter((polygon) => pointInRing(ring[0]!, polygon.outer))
            .reduce<(typeof polygons)[number] | undefined>((best, p) => (!best || p.area < best.area ? p : best), undefined);
        owner?.holes.push(ring);
    });
    return polygons.map(({ outer, holes, min, max }) => ({ outer, holes, min, max }));
}

/**
 * Triangulates the polygon and cuts every triangle along the terrain mesh, so each piece lies in the plane of one
 * terrain triangle and the fill follows the surface exactly. Works in grid coordinates (column/row as floats),
 * where the terrain triangles are half unit squares.
 */
export function addDrapedPolygon(
    builder: DrapedSurfaceBuilder,
    polygon: Region,
    model: TerrainModel,
    offset: number,
    color: HexColor
): void {
    const grid = new GridFrame(model);
    const rings = [polygon.outer, ...polygon.holes].map((ring) => ring.map((p) => grid.toGrid(p)));
    const flat: number[] = [];
    const holeIndices: number[] = [];
    for (const [i, ring] of rings.entries()) {
        if (i > 0) holeIndices.push(flat.length / 2);
        for (const p of ring) flat.push(p.x, p.z);
    }
    const triangles = earcut(flat, holeIndices);
    const vertex = (index: number): Point2 => ({ x: flat[index * 2]!, z: flat[index * 2 + 1]! });
    for (let t = 0; t < triangles.length; t += 3) {
        const triangle = [vertex(triangles[t]!), vertex(triangles[t + 1]!), vertex(triangles[t + 2]!)];
        for (const piece of grid.cutAlongCells(triangle)) {
            const points = piece.map((p) => {
                const local = grid.toLocal(p);
                return { x: local.x, y: terrainHeightAt(model, local.x, local.z) + offset, z: local.z };
            });
            for (let i = 1; i < points.length - 1; i++) builder.addTriangle(points[0]!, points[i]!, points[i + 1]!, color);
        }
    }
}

/** Maps local x/z to grid coordinates of the terrain (column, row as floats) and back. */
class GridFrame {
    private readonly scaleX: number;
    private readonly scaleZ: number;
    private readonly columns: number;
    private readonly rows: number;

    constructor(private readonly model: TerrainModel) {
        const { min, max } = model.bounds;
        this.columns = Math.max(model.width - 1, 1);
        this.rows = Math.max(model.height - 1, 1);
        this.scaleX = (max.x - min.x) / this.columns || 1;
        this.scaleZ = (max.z - min.z) / this.rows || 1;
    }

    toGrid(p: Point2): Point2 {
        return { x: (p.x - this.model.bounds.min.x) / this.scaleX, z: (p.z - this.model.bounds.min.z) / this.scaleZ };
    }

    toLocal(p: Point2): Point2 {
        return { x: this.model.bounds.min.x + p.x * this.scaleX, z: this.model.bounds.min.z + p.z * this.scaleZ };
    }

    /** Pieces of a triangle (grid coordinates) inside the terrain triangles it overlaps; outside the grid is dropped. */
    cutAlongCells(triangle: readonly Point2[]): (readonly Point2[])[] {
        const xs = triangle.map((p) => p.x);
        const zs = triangle.map((p) => p.z);
        const col0 = Math.max(Math.floor(Math.min(...xs)), 0);
        const col1 = Math.min(Math.ceil(Math.max(...xs)), this.columns);
        const row0 = Math.max(Math.floor(Math.min(...zs)), 0);
        const row1 = Math.min(Math.ceil(Math.max(...zs)), this.rows);
        const pieces: (readonly Point2[])[] = [];
        const index = this.model.triangleIndex;
        if (index) {
            // simplified mesh (ADR-0023): one piece per mesh triangle the triangle overlaps
            for (const t of trianglesInBox(index, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
                const piece = clipToTriangle(triangle, index.coordinates, 6 * t);
                if (piece.length >= 3) pieces.push(piece);
            }
            return pieces;
        }
        for (let row = row0; row < row1; row++) {
            for (let col = col0; col < col1; col++) {
                // the two halves of the cell, split along the same diagonal as the terrain mesh
                const halves = cellSplitsNorthWestToSouthEast(this.model, col, row)
                    ? [
                          clip(triangle, [(p) => p.z - row, (p) => col + 1 - p.x, (p) => p.x - col - (p.z - row)]),
                          clip(triangle, [(p) => p.x - col, (p) => row + 1 - p.z, (p) => p.z - row - (p.x - col)]),
                      ]
                    : [
                          clip(triangle, [(p) => p.x - col, (p) => p.z - row, (p) => col + row + 1 - p.x - p.z]),
                          clip(triangle, [(p) => col + 1 - p.x, (p) => row + 1 - p.z, (p) => p.x + p.z - col - row - 1]),
                      ];
                for (const half of halves) if (half.length >= 3) pieces.push(half);
            }
        }
        return pieces;
    }
}

/** Positive if `p` lies left of the edge a→b, i.e. inside a counter-clockwise triangle; 0 on the edge. */
const sideOf = (p: Point2, ax: number, az: number, bx: number, bz: number): number => (bx - p.x) * (az - p.z) - (bz - p.z) * (ax - p.x);

/**
 * The part of a convex polygon inside the counter-clockwise triangle whose corners start at `at[i]` (x, z each); fewer
 * than three points if there is none. The same result as `clip`, but cheap for the many triangles that only lie close:
 * the hot path of `cutAlongCells`.
 */
function clipToTriangle(polygon: readonly Point2[], at: ArrayLike<number>, i: number): readonly Point2[] {
    for (let e = 0; e < 6; e += 2) {
        const next = (e + 2) % 6;
        if (polygon.every((p) => sideOf(p, at[i + e]!, at[i + e + 1]!, at[i + next]!, at[i + next + 1]!) < 0)) return [];
    }
    let result = polygon;
    for (let e = 0; e < 6 && result.length >= 3; e += 2) {
        const next = (e + 2) % 6;
        result = clipToEdge(result, at[i + e]!, at[i + e + 1]!, at[i + next]!, at[i + next + 1]!);
    }
    return result;
}

/** The part of a convex polygon left of the edge a→b; the polygon itself if nothing is cut off. */
function clipToEdge(polygon: readonly Point2[], ax: number, az: number, bx: number, bz: number): readonly Point2[] {
    const sides = polygon.map((p) => sideOf(p, ax, az, bx, bz));
    if (sides.every((side) => side >= 0)) return polygon;
    const result: Point2[] = [];
    for (let i = 0; i < polygon.length; i++) {
        const next = (i + 1) % polygon.length;
        addClipped(result, polygon[i]!, polygon[next]!, sides[i]!, sides[next]!);
    }
    return result;
}

/** One step of Sutherland–Hodgman: `a` if it lies inside, and where a→b crosses the border (`fa`, `fb` ≥ 0 inside). */
function addClipped(result: Point2[], a: Point2, b: Point2, fa: number, fb: number): void {
    if (fa >= 0) result.push(a);
    if (fa >= 0 !== fb >= 0) {
        const t = fa / (fa - fb);
        result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
}

/** Sutherland–Hodgman clipping of a convex polygon against half-planes `f(p) ≥ 0` (f linear). */
function clip(polygon: readonly Point2[], halfPlanes: readonly ((p: Point2) => number)[]): Point2[] {
    let result = polygon.slice();
    for (const f of halfPlanes) {
        const input = result;
        result = [];
        for (let i = 0; i < input.length; i++) {
            const a = input[i]!;
            const b = input[(i + 1) % input.length]!;
            addClipped(result, a, b, f(a), f(b));
        }
        if (result.length < 3) return [];
    }
    return result;
}

/** Points closer than this (metres) are stored as one; grid-line crossings of neighbouring pieces meet within it. */
const SHARED_POINT_PRECISION = 0.001;

/** Range of the rounded coordinates in a key: ±2²⁵ steps of `SHARED_POINT_PRECISION`, i.e. ±33 km. */
const KEY_RANGE = 2 ** 25;

/** A number unique per point rounded to `SHARED_POINT_PRECISION`; fits a double exactly (< 2⁵²). */
function pointKey(x: number, z: number): number {
    const i = Math.round(x / SHARED_POINT_PRECISION) + KEY_RANGE;
    const j = Math.round(z / SHARED_POINT_PRECISION) + KEY_RANGE;
    return i * 2 * KEY_RANGE + j;
}

/**
 * Collects triangles into an indexed mesh: a point used by several triangles (same place within
 * `SHARED_POINT_PRECISION`, same colour) is stored once. Cutting the fill along the terrain yields many small pieces
 * around the same points; sharing keeps ≈ 20 % of the corners (bands ≈ 35 %).
 */
export class DrapedSurfaceBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];
    private readonly indices: number[] = [];
    /** Point indices per colour, by `pointKey`. */
    private readonly ids = new Map<HexColor, Map<number, number>>();

    addTriangle(
        a: { x: number; y: number; z: number },
        b: { x: number; y: number; z: number },
        c: { x: number; y: number; z: number },
        color: HexColor
    ): void {
        // counter-clockwise when viewed from above (+y), like the terrain
        const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        const [p, q] = cross > 0 ? [c, b] : [b, c];
        this.indices.push(this.point(a, color), this.point(p, color), this.point(q, color));
    }

    build(opacity: number): DrapedSurface {
        return {
            positions: Float32Array.from(this.positions),
            colors: Float32Array.from(this.colors),
            indices: Uint32Array.from(this.indices),
            opacity,
        };
    }

    private point(p: { x: number; y: number; z: number }, color: HexColor): number {
        let ids = this.ids.get(color);
        if (!ids) {
            ids = new Map();
            this.ids.set(color, ids);
        }
        // y follows from x and z (draped on the terrain), so it is not part of the key
        const key = pointKey(p.x, p.z);
        let id = ids.get(key);
        if (id === undefined) {
            id = this.positions.length / 3;
            this.positions.push(p.x, p.y, p.z);
            this.colors.push(...hexToRgb(color));
            ids.set(key, id);
        }
        return id;
    }
}
