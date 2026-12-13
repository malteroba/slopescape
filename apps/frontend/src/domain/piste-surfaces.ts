import earcut from 'earcut';
import { type Region, bandShape, outsideRegions, region } from './band-polygon';
import { type FeatureLayer, type Point2, SegmentBuilder, clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import { LocalProjection } from './local-projection';
import { DEFAULT_RENDERING_STYLE, type PisteStyle } from './rendering-style';
import type { SkiFeature, SkiRun } from './ski-feature';
import { type HexColor, difficultyRank, hexToRgb, runColor } from './ski-feature-style';
import { type TerrainModel, cellSplitsNorthWestToSouthEast, terrainHeightAt } from './terrain-model';
import { trianglesInBox, vertexCoordinates } from './triangle-index';

/** Triangles lying on the terrain; overlapping triangles of one surface must not darken each other when `opacity` < 1. */
export interface PisteSurface {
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

/** Runs as vector geometry: filled, outlined surfaces plus centre lines. */
export interface PisteScene {
    /**
     * In drawing order, later on top: the bands of estimated width, then the mapped areas, each with its outline;
     * empty for opacity 0.
     */
    surfaces: PisteSurface[];
    /** Runs mapped as lines; empty for opacity 0 (the default: areas and bands show the runs). */
    centerLines: FeatureLayer;
}

/** Distance within which the border of one run counts as shared with a run of the same colour, in metres. */
const SHARED_BORDER_M = 0.5;

interface OwnedRegion extends Region {
    /** The run (area) or band it belongs to; its own outline is not trimmed by it. */
    owner: number;
}

interface PendingOutline {
    polyline: Point2[];
    /** Colour of the run, to find the runs of the same colour. */
    color: HexColor;
    outlineColor: HexColor;
    owner: number;
    builder: SegmentBuilder;
}

interface Polygon {
    outer: Point2[];
    holes: Point2[][];
    min: Point2;
    max: Point2;
}

/**
 * Turns runs into vector geometry on the terrain (FR-FEAT-003), sharp at any zoom:
 * - runs mapped as areas are filled with their real shape and outlined;
 * - runs mapped as lines get their centre line (if its opacity is above 0); inside such an area nothing else;
 * - all other line runs get an outlined band of estimated width around their line.
 * Everything outside the terrain is cut off.
 */
export function buildPistes(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: PisteStyle = DEFAULT_RENDERING_STYLE.pistes
): PisteScene {
    const { offset, estimatedWidth, coveredFraction } = style;
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const drape = (p: Point2): { x: number; y: number; z: number } => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + offset, z: p.z });
    // where runs of one surface overlap, the first one drawn shows (one stencil value per surface): the easier run
    const runs = features
        .filter((feature): feature is SkiRun => feature.kind === 'run')
        .sort((a, b) => difficultyRank(a) - difficultyRank(b));
    const areas = new TriangleBuilder();
    const bands = new TriangleBuilder();
    // the opacities are applied against white and the runs drawn opaque, so they look the same on snow, rock or
    // forest: as if on white ground, without letting the ground below show through; a part with opacity 0 is left
    // empty (on white it would be white)
    const areaOutlines = new SegmentBuilder(style.outlineWidth, 1);
    const bandOutlines = new SegmentBuilder(style.outlineWidth, 1);
    const centerLines = new SegmentBuilder(style.centerLineWidth, 1);
    const areaPolygons: Polygon[] = [];
    // outlines are drawn once all runs are known: where a run meets another one of the same colour, the border between
    // them is left out, so they read as one run
    const pending: PendingOutline[] = [];
    const regions = new Map<HexColor, OwnedRegion[]>();
    const addRegion = (color: HexColor, owner: number, r: Region): void => {
        const list = regions.get(color) ?? [];
        list.push({ ...r, owner });
        regions.set(color, list);
    };
    let owner = 0;

    for (const run of runs.filter((r) => r.isArea)) {
        const color = runColor(run, style.colors);
        const areaColor = onWhite(color, style.areaOpacity);
        const outlineColor = onWhite(color, style.outlineOpacity);
        const rings = run.lines.map((line) => openRing(project(line, projection))).filter((ring) => ring.length >= 3);
        owner++;
        for (const polygon of groupRings(rings)) {
            areaPolygons.push(polygon);
            if (style.areaOpacity > 0) {
                addPolygon(areas, polygon, model, offset, areaColor);
                addRegion(color, owner, polygon);
            }
        }
        for (const ring of style.outlineOpacity > 0 ? rings : []) {
            pending.push({ polyline: [...ring, ring[0]!], color, outlineColor, owner, builder: areaOutlines });
        }
    }

    for (const run of runs.filter((r) => !r.isArea)) {
        const color = runColor(run, style.colors);
        const bandColor = onWhite(color, style.areaOpacity);
        const outlineColor = onWhite(color, style.outlineOpacity);
        const centerLineColor = onWhite(color, style.centerLineOpacity);
        for (const line of run.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                const points = densify(piece, spacing);
                if (points.length < 2) continue;
                if (style.centerLineOpacity > 0) centerLines.addPolyline(points.map(drape), centerLineColor);
                if (style.areaOpacity > 0 && insideFraction(points, areaPolygons) < coveredFraction) {
                    const { fills, outlines } = bandShape(piece, estimatedWidth);
                    owner++;
                    for (const outer of fills) {
                        const r = region(outer);
                        addPolygon(bands, { ...r, holes: [] }, model, offset, bandColor);
                        addRegion(color, owner, r);
                    }
                    // outlined like the areas, so a band stands out from the ground and from other runs
                    for (const polyline of style.outlineOpacity > 0 ? outlines : []) {
                        pending.push({ polyline, color, outlineColor, owner, builder: bandOutlines });
                    }
                }
            }
        }
    }

    for (const { polyline, color, outlineColor, owner: own, builder } of pending) {
        const others = (regions.get(color) ?? []).filter((r) => r.owner !== own);
        for (const part of outsideRegions(polyline, others, SHARED_BORDER_M)) {
            for (const piece of clipToBounds(part, model.bounds)) builder.addPolyline(densify(piece, spacing).map(drape), outlineColor);
        }
    }

    return {
        // areas are mapped, bands only estimated: where they overlap, the area lies on top
        surfaces: [
            { ...bands.build(1), outline: bandOutlines.build() },
            { ...areas.build(1), outline: areaOutlines.build() },
        ],
        centerLines: centerLines.build(),
    };
}

/** `color` at `opacity` over white, as an opaque colour (sRGB, blended per channel like the renderer blends). */
export function onWhite(color: HexColor, opacity: number): HexColor {
    let result = 0;
    for (const shift of [16, 8, 0]) {
        const channel = (color >> shift) & 0xff;
        result = (result << 8) | Math.round(255 + (channel - 255) * opacity);
    }
    return result;
}

/** Drops the closing point of a ring. */
function openRing(points: Point2[]): Point2[] {
    const first = points[0];
    const last = points[points.length - 1];
    return first && last && points.length > 1 && first.x === last.x && first.z === last.z ? points.slice(0, -1) : points;
}

/**
 * Rebuilds polygons from flat rings (the import loses the grouping): a ring inside an even number of other rings
 * is an outer ring, otherwise a hole of the smallest outer ring containing it.
 */
export function groupRings(rings: readonly Point2[][]): Polygon[] {
    const depth = rings.map((ring, i) => rings.filter((other, j) => j !== i && pointInRing(ring[0]!, other)).length);
    const polygons = rings
        .filter((_, i) => depth[i]! % 2 === 0)
        .map((outer) => ({ outer, holes: [] as Point2[][], area: Math.abs(ringArea(outer)), ...extent(outer) }));
    rings.forEach((ring, i) => {
        if (depth[i]! % 2 === 0) return;
        const owner = polygons
            .filter((polygon) => pointInRing(ring[0]!, polygon.outer))
            .reduce<(typeof polygons)[number] | undefined>((best, p) => (!best || p.area < best.area ? p : best), undefined);
        owner?.holes.push(ring);
    });
    return polygons.map(({ outer, holes, min, max }) => ({ outer, holes, min, max }));
}

function extent(points: readonly Point2[]): { min: Point2; max: Point2 } {
    const xs = points.map((p) => p.x);
    const zs = points.map((p) => p.z);
    return { min: { x: Math.min(...xs), z: Math.min(...zs) }, max: { x: Math.max(...xs), z: Math.max(...zs) } };
}

function ringArea(ring: readonly Point2[]): number {
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j]!.x - ring[i]!.x) * (ring[j]!.z + ring[i]!.z);
    return sum / 2;
}

function pointInRing(p: Point2, ring: readonly Point2[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}

function pointInPolygon(p: Point2, polygon: Polygon): boolean {
    if (p.x < polygon.min.x || p.x > polygon.max.x || p.z < polygon.min.z || p.z > polygon.max.z) return false;
    return pointInRing(p, polygon.outer) && !polygon.holes.some((hole) => pointInRing(p, hole));
}

function insideFraction(points: readonly Point2[], polygons: readonly Polygon[]): number {
    if (polygons.length === 0) return 0;
    const inside = points.filter((p) => polygons.some((polygon) => pointInPolygon(p, polygon))).length;
    return inside / points.length;
}

/**
 * Triangulates the polygon and cuts every triangle along the terrain mesh, so each piece lies in the plane of one
 * terrain triangle and the fill follows the surface exactly. Works in grid coordinates (column/row as floats),
 * where the terrain triangles are half unit squares.
 */
function addPolygon(builder: TriangleBuilder, polygon: Polygon, model: TerrainModel, offset: number, color: HexColor): void {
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
    cutAlongCells(triangle: readonly Point2[]): Point2[][] {
        const xs = triangle.map((p) => p.x);
        const zs = triangle.map((p) => p.z);
        const col0 = Math.max(Math.floor(Math.min(...xs)), 0);
        const col1 = Math.min(Math.ceil(Math.max(...xs)), this.columns);
        const row0 = Math.max(Math.floor(Math.min(...zs)), 0);
        const row1 = Math.min(Math.ceil(Math.max(...zs)), this.rows);
        const pieces: Point2[][] = [];
        const index = this.model.triangleIndex;
        if (index) {
            // simplified mesh (ADR-0023): one piece per mesh triangle the triangle overlaps
            for (const t of trianglesInBox(index, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
                const [ax, az, bx, bz, cx, cz] = vertexCoordinates(this.model.indices, this.model.width, t);
                // inside of each counter-clockwise edge p→q: (qx - x)(pz - z) - (qz - z)(px - x) ≥ 0
                const edge =
                    (px: number, pz: number, qx: number, qz: number) =>
                    (p: Point2): number =>
                        (qx - p.x) * (pz - p.z) - (qz - p.z) * (px - p.x);
                const piece = clip(triangle, [edge(ax, az, bx, bz), edge(bx, bz, cx, cz), edge(cx, cz, ax, az)]);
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

/** Sutherland–Hodgman clipping of a convex polygon against half-planes `f(p) ≥ 0` (f linear). */
function clip(polygon: readonly Point2[], halfPlanes: readonly ((p: Point2) => number)[]): Point2[] {
    let result = polygon.slice();
    for (const f of halfPlanes) {
        const input = result;
        result = [];
        for (let i = 0; i < input.length; i++) {
            const a = input[i]!;
            const b = input[(i + 1) % input.length]!;
            const fa = f(a);
            const fb = f(b);
            if (fa >= 0) result.push(a);
            if (fa >= 0 !== fb >= 0) {
                const t = fa / (fa - fb);
                result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
            }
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
class TriangleBuilder {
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

    build(opacity: number): PisteSurface {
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
