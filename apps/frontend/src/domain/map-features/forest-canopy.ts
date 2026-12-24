import { LocalProjection } from '@/domain/geometry/local-projection';
import { ISO, MaskGrid, keepOffIso } from '@/domain/geometry/mask-grid';
import { simplifyOutlines, traceOutlines } from '@/domain/geometry/mask-outline';
import { pointInRegion, region, ringArea, signedArea } from '@/domain/geometry/polygon-2d';
import { PolygonMesh } from '@/domain/geometry/polygon-mesh';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { type Rgb, hexToRgb, shaded } from '@/domain/shared/color';
import { gridHash } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { type ForestClearings, forestAisles } from './forest-aisles';

/**
 * Smallest width of an aisle in the mask, in cells. Above one cell every grid row or column crossing the aisle has a
 * point inside it, so the aisle stays continuous wherever its line runs; a narrower one could miss every grid point.
 */
const MIN_AISLE_CELLS = 1.2;
/** Canopy height at the forest edge as a fraction of `canopyHeight`; the canopy rounds off towards its edge. */
const EDGE_HEIGHT_FACTOR = 0.7;
/** Edge walls reach this far below the ground so that they do not float on slopes. */
const FOUNDATION_M = 1;
const WALL_SHADE = 0.8;
/** Brightness of a canopy facet deviates from the canopy colour by up to this fraction. */
const FACET_VARIATION = 0.12;
/** Corners of the outline cutting off up to this share of a facet's square are dropped. */
const MAX_CUT_SHARE = 1 / 24;
/** Longest edge made by straightening the outline, in facet sizes. */
const MAX_EDGE_FACTOR = 1.5;
/** The ground may rise above a straightened edge by this fraction of `canopyHeight`. */
const MAX_EDGE_RISE = 0.25;
/** Distance of the canopy points from the outline, in facet sizes. */
const EDGE_MARGIN = 0.35;
/** Corners of the terrain closer to the canopy than this fraction of `canopyHeight` become points of it. */
const MIN_CLEARANCE = 0.4;
const MAX_CLEARANCE_PASSES = 4;
/** Distance of the points checked for clearance along the edges of the terrain mesh. */
const RIDGE_STEP_M = 25;
/** An edge of the terrain mesh is a ridge if it rises this far above the ground at `RIDGE_WIDTH_M` to its sides. */
const MIN_RIDGE_M = 1;
const RIDGE_WIDTH_M = 10;
/** Step at which the ground below an edge is checked. */
const GROUND_STEP_M = 15;
type ForestRenderingStyle = Pick<RenderingStyle, 'forest' | 'runs' | 'buildings' | 'roads' | 'water'>;

/**
 * Forests as one low-poly solid (FR-FEAT-005): a closed canopy following the terrain, with walls down to the ground
 * along the edges. Runs, lifts, buildings, roads and water cut clearings. The forest areas are rasterised to a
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
    if (forests.length === 0) return new SolidBuilder().build();

    const mask = new MaskGrid(model.bounds, style.forest.cellSize);
    const forest = mask.layer(0);
    for (const feature of forests) mask.fill(forest, feature.rings.map(toLocal), 1);
    mask.blur(forest);

    const open = mask.layer(1);
    const minHalfWidth = (MIN_AISLE_CELLS * mask.cellSize) / 2;
    for (const aisle of forestAisles(clearings, projection, style)) {
        if (aisle.type === 'area') mask.fill(open, aisle.rings, 0);
        else mask.clearAround(open, aisle.line, Math.max(aisle.halfWidthM, minHalfWidth), aisle.closed);
    }
    for (let k = 0; k < forest.length; k++) forest[k] = Math.min(forest[k]!, open[k]!);
    mask.clearBorder(forest);
    mask.removeSmallPatches(forest, ISO, style.forest.minPatchAreaM2);
    keepOffIso(forest);

    return new ForestBuilder(mask, forest, model, style.forest).build();
}

/** A stretch of forest: its outline with the clearings in it. */
interface Stand {
    outer: Point2[];
    holes: Point2[][];
}

/**
 * Turns the mask into the canopy and its edge walls: the outlines are traced and straightened, the canopy between them
 * is an irregular triangulation of one point per `facetSize`, preferably a corner of the terrain mesh, so its facets
 * follow the facets of the terrain. Every facet has a colour of its own.
 */
class ForestBuilder {
    private readonly builder = new SolidBuilder();
    private readonly canopy: Rgb;
    private readonly wall: Rgb;
    /** Points the canopy may use, and the grid of `facetSize` cells to find them. */
    private readonly sites: Point2[] = [];
    private readonly siteCells = new Map<number, number[]>();
    /** The site of every cell the canopy uses in any case. */
    private readonly cellSites = new Set<number>();

    constructor(
        private readonly mask: MaskGrid,
        private readonly values: Float32Array,
        private readonly model: TerrainModel,
        private readonly style: RenderingStyle['forest']
    ) {
        this.canopy = hexToRgb(style.colors.canopy);
        this.wall = shaded(this.canopy, WALL_SHADE);
    }

    build(): SolidMesh {
        const { facetSize, canopyHeight } = this.style;
        const rings = traceOutlines(this.mask, this.values, ISO);
        const stands = groupRings(
            rings,
            simplifyOutlines(rings, {
                maxAreaM2: facetSize ** 2 * MAX_CUT_SHARE,
                maxEdgeM: facetSize * MAX_EDGE_FACTOR,
                mayJoin: (a, b) => this.groundAboveChord(a, b, 1) <= canopyHeight * MAX_EDGE_RISE,
            })
        );
        this.collectSites();
        for (const stand of stands) this.addStand(stand);
        return this.builder.build();
    }

    private collectSites(): void {
        const { model, style } = this;
        const vertexAt = (vertex: number): Point2 => ({ x: model.positions[3 * vertex]!, z: model.positions[3 * vertex + 2]! });
        for (const vertex of new Set(model.indices)) this.addSite(vertexAt(vertex));
        const terrainCorners = this.sites.length;
        // ridges between two corners can come through the canopy as well
        for (let e = 0; e < model.indices.length; e++) {
            const [a, b] = [model.indices[e]!, model.indices[e - (e % 3) + ((e + 1) % 3)]!];
            if (a > b) continue;
            const [from, to] = [vertexAt(a), vertexAt(b)];
            const parts = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / RIDGE_STEP_M);
            if (parts < 2 || !this.isRidge(from, to)) continue;
            for (let k = 1; k < parts; k++)
                this.addSite({ x: from.x + (k / parts) * (to.x - from.x), z: from.z + (k / parts) * (to.z - from.z) });
        }
        const { min } = this.mask;
        const [columns, rows] = [this.siteColumns, Math.ceil((this.mask.max.z - min.z) / style.facetSize)];
        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                // the corner of the terrain nearest to a random point of the cell, else that point itself
                const target = {
                    x: min.x + (column + 0.15 + 0.7 * gridHash(column, row, 0)) * style.facetSize,
                    z: min.z + (row + 0.15 + 0.7 * gridHash(column, row, 1)) * style.facetSize,
                };
                let best: number | undefined;
                let bestDistance = Infinity;
                for (const id of this.siteCells.get(row * columns + column) ?? []) {
                    if (id >= terrainCorners || !this.isInsideForest(this.sites[id]!)) continue;
                    const distance = Math.hypot(this.sites[id]!.x - target.x, this.sites[id]!.z - target.z);
                    if (distance < bestDistance) [best, bestDistance] = [id, distance];
                }
                if (best === undefined && this.isInsideForest(target)) best = this.addSite(target);
                if (best !== undefined) this.cellSites.add(best);
            }
        }
    }

    /** Whether the ground falls away to both sides of the line, on average, in the forest. */
    private isRidge(from: Point2, to: Point2): boolean {
        const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
        if (!this.isForestAt(middle.x, middle.z)) return false;
        const scale = RIDGE_WIDTH_M / Math.hypot(to.x - from.x, to.z - from.z);
        const across = { x: -(to.z - from.z) * scale, z: (to.x - from.x) * scale };
        const left = this.groundAt({ x: middle.x + across.x, z: middle.z + across.z });
        const right = this.groundAt({ x: middle.x - across.x, z: middle.z - across.z });
        return this.groundAt(middle) - (left + right) / 2 >= MIN_RIDGE_M;
    }

    private get siteColumns(): number {
        return Math.ceil((this.mask.max.x - this.mask.min.x) / this.style.facetSize) + 1;
    }

    private addSite(point: Point2): number | undefined {
        if (!this.isForestAt(point.x, point.z)) return undefined;
        const id = this.sites.push(point) - 1;
        const { min } = this.mask;
        const { facetSize } = this.style;
        const cell = Math.floor((point.z - min.z) / facetSize) * this.siteColumns + Math.floor((point.x - min.x) / facetSize);
        const own = this.siteCells.get(cell);
        if (own) own.push(id);
        else this.siteCells.set(cell, [id]);
        return id;
    }

    /** Whether the forest reaches far enough around the point; next to the outline it would only make slivers. */
    private isInsideForest(point: Point2): boolean {
        const margin = this.style.facetSize * EDGE_MARGIN;
        for (let k = 0; k < 8; k++) {
            const angle = (k * Math.PI) / 4;
            if (!this.isForestAt(point.x + margin * Math.cos(angle), point.z + margin * Math.sin(angle))) return false;
        }
        return true;
    }

    private isForestAt(x: number, z: number): boolean {
        const { min, dx, dz, nx, nz } = this.mask;
        const i = Math.round((x - min.x) / dx);
        const j = Math.round((z - min.z) / dz);
        return i >= 0 && j >= 0 && i < nx && j < nz && this.values[j * nx + i]! >= ISO;
    }

    private *sitesIn(minX: number, minZ: number, maxX: number, maxZ: number): Iterable<number> {
        const { min } = this.mask;
        const { facetSize } = this.style;
        const columns = this.siteColumns;
        for (let row = Math.floor((minZ - min.z) / facetSize); row <= Math.floor((maxZ - min.z) / facetSize); row++) {
            for (let column = Math.floor((minX - min.x) / facetSize); column <= Math.floor((maxX - min.x) / facetSize); column++) {
                yield* this.siteCells.get(row * columns + column) ?? [];
            }
        }
    }

    private addStand({ outer, holes }: Stand): void {
        const mesh = new PolygonMesh([outer, ...holes], this.sites, (...box) => this.sitesIn(...box));
        const heights = mesh.points.map((point) => this.edgeHeight(point));
        const insert = (site: number): void => {
            const index = mesh.insert(site);
            if (index !== undefined) heights[index] = this.canopyHeight(this.sites[site]!);
        };
        const open = [...this.standSites(mesh, outer)];
        for (const site of open) if (this.cellSites.has(site)) insert(site);
        // where the ground would come too close to the canopy or through it; new points can lower the canopy elsewhere
        for (let pass = 0, inserted = true; inserted && pass < MAX_CLEARANCE_PASSES; pass++) {
            inserted = false;
            for (const site of open) {
                if (!mesh.isOpen(site)) continue;
                const { corners, weights } = mesh.locate(site);
                const height = corners.reduce((sum, corner, k) => sum + weights[k]! * heights[corner]!, 0);
                if (height - this.groundAt(this.sites[site]!) >= this.style.canopyHeight * MIN_CLEARANCE) continue;
                insert(site);
                inserted = true;
            }
        }
        this.addCanopy(mesh, heights);
        this.addWalls(mesh, heights);
    }

    /** The sites in the stand. */
    private *standSites(mesh: PolygonMesh, outer: readonly Point2[]): Iterable<number> {
        const { min, max } = region([...outer]);
        for (const site of this.sitesIn(min.x, min.z, max.x, max.z)) if (mesh.isOpen(site)) yield site;
    }

    private addCanopy({ triangles, points }: PolygonMesh, heights: readonly number[]): void {
        for (let k = 0; k < triangles.length; k += 3) {
            const corners = [triangles[k]!, triangles[k + 1]!, triangles[k + 2]!].map((v) => [points[v]!.x, heights[v]!, points[v]!.z]);
            const [x, z] = [0, 2].map((axis) => Math.round(corners.reduce((sum, corner) => sum + corner[axis]!, 0)));
            const shade = 1 + FACET_VARIATION * (2 * gridHash(x!, z!, 2) - 1);
            this.builder.addTriangle(corners[0]!, corners[1]!, corners[2]!, shaded(this.canopy, shade));
        }
    }

    /** Walls under the outline; they reach below the ground everywhere along an edge, not only at its ends. */
    private addWalls({ triangles, halfedges, points }: PolygonMesh, heights: readonly number[]): void {
        const edges: [number, number][] = [];
        const foundation = new Map<number, number>();
        halfedges.forEach((opposite, e) => {
            if (opposite >= 0) return;
            const [a, b] = [triangles[e]!, triangles[e - (e % 3) + ((e + 1) % 3)]!];
            edges.push([a, b]);
            const depth = FOUNDATION_M + this.groundAboveChord(points[a]!, points[b]!, -1);
            for (const v of [a, b]) foundation.set(v, Math.max(foundation.get(v) ?? 0, depth));
        });
        const top = (v: number): number[] => [points[v]!.x, heights[v]!, points[v]!.z];
        const bottom = (v: number): number[] => [points[v]!.x, this.groundAt(points[v]!) - foundation.get(v)!, points[v]!.z];
        for (const [a, b] of edges) {
            this.builder.addTriangle(bottom(a), bottom(b), top(b), this.wall);
            this.builder.addTriangle(bottom(a), top(b), top(a), this.wall);
        }
    }

    /** How far the ground rises above (`side` 1) or falls below (-1) the straight line between the ground at two points. */
    private groundAboveChord(a: Point2, b: Point2, side: 1 | -1): number {
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / GROUND_STEP_M);
        const [start, end] = [this.groundAt(a), this.groundAt(b)];
        let most = 0;
        for (let k = 1; k < steps; k++) {
            const t = k / steps;
            const ground = this.groundAt({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) });
            most = Math.max(most, side * (ground - (start + t * (end - start))));
        }
        return most;
    }

    private canopyHeight(point: Point2): number {
        return this.groundAt(point) + this.style.canopyHeight * this.variation(point);
    }

    private edgeHeight(point: Point2): number {
        return this.groundAt(point) + EDGE_HEIGHT_FACTOR * this.style.canopyHeight * this.variation(point);
    }

    private variation(point: Point2): number {
        return 1 + this.style.heightVariation * (2 * gridHash(Math.round(point.x), Math.round(point.z), 3) - 1);
    }

    private groundAt(point: Point2): number {
        return terrainHeightAt(this.model, point.x, point.z);
    }
}

/** Assigns the holes among the simplified rings to the outer rings around them, judged by the traced ones. */
function groupRings(traced: readonly Point2[][], simplified: readonly Point2[][]): Stand[] {
    const outers = traced.flatMap((ring, k) =>
        signedArea(ring) < 0
            ? [{ ring: region(ring), area: ringArea(ring), stand: { outer: simplified[k]!, holes: [] as Point2[][] } }]
            : []
    );
    traced.forEach((ring, k) => {
        if (signedArea(ring) < 0) return;
        const around = outers.filter((outer) => pointInRegion(ring[0]!, outer.ring));
        // nested stands: the smallest one around the hole
        const owner = around.reduce<(typeof around)[number] | undefined>((best, o) => (best && best.area <= o.area ? best : o), undefined);
        owner?.stand.holes.push(simplified[k]!);
    });
    return outers.map((outer) => outer.stand);
}
