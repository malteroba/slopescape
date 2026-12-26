import { LocalProjection } from '@/domain/geometry/local-projection';
import { ringArea } from '@/domain/geometry/polygon-2d';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { type Rgb, hexToRgb } from '@/domain/shared/color';
import { continueHash, finishHash, hashState, hashString } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import { DEFAULT_RENDERING_STYLE, type RockStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** Corners of the boulders' waist; low-poly like the trees. */
const SIDES = 5;
/** Brightness deviation between boulders, as a fraction. */
const SHADE_VARIATION = 0.12;

/** Boulders lie on ground up to 38° (tangent), about the angle of repose; steeper rock faces stay free of them. */
const MAX_REST_SLOPE = Math.tan((38 * Math.PI) / 180);
/** Distance from the boulder at which the ground heights are compared for its slope. */
const STEEPNESS_REACH_M = 10;
/** Cells looked at first per boulder wanted: some lie on steep ground, outside the terrain or in a hole. */
const RANK_LIMIT_MARGIN = 2;

interface PlacedBoulder {
    key: string;
    at: Point2;
    diameter: number;
}

/**
 * Boulders in bare-rock and scree areas (FR-FEAT-012) as irregular low-poly double pyramids, sunk into the terrain.
 * The areas are covered by a world-aligned grid of `rockSpacing` / `screeSpacing`; each cell holds one boulder at a
 * stable random position, kept if it lies inside the area (even-odd) and the terrain and could rest there (`isTooSteep`). Above `maxBoulders` a stable
 * random selection is kept. Sizes are true metres.
 */
export function buildBoulders(
    features: readonly LandCoverFeature[],
    model: TerrainModel,
    style: RockStyle = DEFAULT_RENDERING_STYLE.rocks
): SolidMesh {
    const builder = new SolidBuilder();
    const rgb = hexToRgb(style.color);
    for (const boulder of placeBoulders(features, model, style)) {
        builder.startObject();
        addBoulder(builder, boulder, model, rgb);
    }
    return builder.build();
}

/**
 * The boulders with the lowest ranks. Large areas have many times more cells than boulders are kept, so only cells below
 * a rank limit are looked at, estimated from the size of the areas; the limit rises until enough boulders are found.
 * The result is the same as with all cells.
 */
function placeBoulders(features: readonly LandCoverFeature[], model: TerrainModel, style: RockStyle): PlacedBoulder[] {
    const cells = estimatedCells(features, model, style);
    for (let limit = cells > 0 ? (RANK_LIMIT_MARGIN * style.maxBoulders) / cells : 1; ; limit *= 2) {
        const maxRank = limit > 0 ? Math.min(limit, 1) : 1;
        const placed = placeBelowRank(features, model, style, maxRank);
        if (placed.length >= style.maxBoulders || maxRank === 1) return placed;
    }
}

/** Number of grid cells in the rock and scree areas, without their holes and overlaps. */
function estimatedCells(features: readonly LandCoverFeature[], model: TerrainModel, style: RockStyle): number {
    const projection = new LocalProjection(model.origin);
    let cells = 0;
    for (const feature of features) {
        if (feature.type !== 'area' || (feature.kind !== 'rock' && feature.kind !== 'scree')) continue;
        const spacing = feature.kind === 'rock' ? style.rockSpacing : style.screeSpacing;
        cells += ringArea((feature.rings[0] ?? []).map((point) => projection.toLocal(point, 0))) / spacing ** 2;
    }
    return cells;
}

/** Places the boulders with a rank below `maxRank` (0–1, 1 for all), at most `maxBoulders`. */
function placeBelowRank(features: readonly LandCoverFeature[], model: TerrainModel, style: RockStyle, maxRank: number): PlacedBoulder[] {
    const projection = new LocalProjection(model.origin);
    const { min, max } = model.bounds;
    // cells already taken per kind, for overlapping areas of the same kind
    const seen = new Map<string, Set<number>>();
    const candidates: Candidate[] = [];
    for (const feature of features) {
        if (feature.type !== 'area' || (feature.kind !== 'rock' && feature.kind !== 'scree')) continue;
        const spacing = feature.kind === 'rock' ? style.rockSpacing : style.screeSpacing;
        const size = feature.kind === 'rock' ? style.rockSize : style.screeSize;
        const taken = seen.get(feature.kind) ?? new Set<number>();
        seen.set(feature.kind, taken);
        const rings = feature.rings.map((ring) =>
            ring.map((point) => {
                const { x, z } = projection.toLocal(point, 0);
                return { x, z };
            })
        );
        const points = rings.flat();
        if (points.length === 0) continue;
        const west = Math.max(Math.min(...points.map((p) => p.x)), min.x);
        const east = Math.min(Math.max(...points.map((p) => p.x)), max.x);
        const north = Math.max(Math.min(...points.map((p) => p.z)), min.z);
        const south = Math.min(Math.max(...points.map((p) => p.z)), max.z);
        const firstRow = Math.floor(north / spacing);
        const bands = rowBands(rings, firstRow, Math.floor(south / spacing), spacing);
        for (let i = Math.floor(west / spacing); i * spacing <= east; i++) {
            // the hash state of the key `<kind>:<i>:`; rows continue it, so no key string is built per cell
            const column = hashState(`${feature.kind}:${i}:`);
            for (let j = firstRow; j * spacing <= south; j++) {
                const band = bands[j - firstRow]!;
                // a point inside the area has edges of the band on both sides
                if (band.edges.length === 0 || (i + 1) * spacing < band.west || i * spacing > band.east) continue;
                const cell = cellNumber(i, j);
                if (taken.has(cell)) continue;
                const key = continueHash(column, String(j));
                const rank = finishHash(continueHash(key, ':rank'));
                if (rank >= maxRank) continue;
                const at = {
                    x: (i + finishHash(continueHash(key, ':x'))) * spacing,
                    z: (j + finishHash(continueHash(key, ':z'))) * spacing,
                };
                if (at.x < min.x || at.x > max.x || at.z < min.z || at.z > max.z || !insideEdges(at, band.edges)) continue;
                taken.add(cell);
                const diameter = size * (1 + style.sizeVariation * (2 * finishHash(continueHash(key, ':size')) - 1));
                candidates.push({ kind: feature.kind, i, j, rank, at, diameter });
            }
        }
    }
    const ordered = maxRank === 1 && candidates.length <= style.maxBoulders ? candidates : candidates.sort((a, b) => a.rank - b.rank);
    const kept: Candidate[] = [];
    for (const candidate of ordered) {
        if (kept.length >= style.maxBoulders) break;
        if (!isTooSteep(model, candidate.at)) kept.push(candidate);
    }
    return kept.map(({ kind, i, j, at, diameter }) => ({ key: `${kind}:${i}:${j}`, at, diameter }));
}

/** Whether the ground is so steep that a boulder would not come to rest there. */
function isTooSteep(model: TerrainModel, { x, z }: Point2): boolean {
    const d = STEEPNESS_REACH_M;
    const dx = terrainHeightAt(model, x + d, z) - terrainHeightAt(model, x - d, z);
    const dz = terrainHeightAt(model, x, z + d) - terrainHeightAt(model, x, z - d);
    return Math.hypot(dx, dz) / (2 * d * model.verticalExaggeration) > MAX_REST_SLOPE;
}

interface Candidate {
    kind: string;
    i: number;
    j: number;
    /** Stable random number (0–1); above `maxBoulders` the lowest ones are kept. */
    rank: number;
    at: Point2;
    diameter: number;
}

/** A number unique per grid cell for |i|, |j| < 2^20 (more than 1000 km at 1 m spacing). */
const cellNumber = (i: number, j: number): number => (i + 2 ** 20) * 2 ** 21 + (j + 2 ** 20);

type Edge = readonly [Point2, Point2];

interface RowBand {
    /** Edges reaching into the row; only they can cross the horizontal through a point of the row. */
    edges: Edge[];
    west: number;
    east: number;
}

/**
 * The edges of the rings per grid row `first`–`last` (z from `row × spacing` to `(row + 1) × spacing`), so that
 * testing a point needs only the edges of its row instead of all edges of the area.
 */
export function rowBands(rings: readonly (readonly Point2[])[], first: number, last: number, spacing: number): RowBand[] {
    const bands: RowBand[] = Array.from({ length: Math.max(last - first + 1, 0) }, () => ({ edges: [], west: Infinity, east: -Infinity }));
    for (const ring of rings) {
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
            const a = ring[i]!;
            const b = ring[k]!;
            // rows the edge reaches into, plus one on each side against rounding at row borders; extra edges that
            // do not straddle a point leave its even-odd count unchanged
            const from = Math.max(Math.floor(Math.min(a.z, b.z) / spacing) - 1, first);
            const to = Math.min(Math.floor(Math.max(a.z, b.z) / spacing) + 1, last);
            for (let row = from; row <= to; row++) {
                const band = bands[row - first]!;
                band.edges.push([a, b]);
                band.west = Math.min(band.west, a.x, b.x);
                band.east = Math.max(band.east, a.x, b.x);
            }
        }
    }
    return bands;
}

/** Even-odd test against the edges of the point's row (as `pointInRing` over all rings, with only the edges that can matter). */
export function insideEdges(p: Point2, edges: readonly Edge[]): boolean {
    let inside = false;
    for (const [a, b] of edges) {
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}

/** A waist ring of `SIDES` corners slightly above the ground, an off-centre top and a bottom below the ground. */
function addBoulder(builder: SolidBuilder, boulder: PlacedBoulder, model: TerrainModel, base: Rgb): void {
    const { key, at, diameter } = boulder;
    const radius = diameter / 2;
    const random = (salt: string): number => hashString(`${key}:${salt}`);
    const shade = 1 + SHADE_VARIATION * (2 * random('shade') - 1);
    const rgb: Rgb = [Math.min(base[0] * shade, 1), Math.min(base[1] * shade, 1), Math.min(base[2] * shade, 1)];
    const turn = random('turn');
    // counter-clockwise seen from above (x east, z south), so that the faces point outwards
    const ring = Array.from({ length: SIDES }, (_, i) => {
        const angle = (-2 * Math.PI * (i + turn + 0.3 * (random(`a${i}`) - 0.5))) / SIDES;
        const r = radius * (0.75 + 0.35 * random(`r${i}`));
        const x = at.x + r * Math.cos(angle);
        const z = at.z + r * Math.sin(angle);
        return [x, terrainHeightAt(model, x, z) + radius * (0.1 + 0.3 * random(`y${i}`)), z];
    });
    const heights = ring.map((p) => p[1]!);
    // above the highest corner so that the boulder stays convex on steep slopes
    const top = [
        at.x + radius * 0.3 * (random('tx') - 0.5),
        Math.max(...heights) + radius * (0.5 + 0.5 * random('top')),
        at.z + radius * 0.3 * (random('tz') - 0.5),
    ];
    const lowest = Math.min(...heights);
    const bottom = [at.x, lowest - radius * 0.8, at.z];
    ring.forEach((a, i) => {
        const b = ring[(i + 1) % SIDES]!;
        builder.addTriangle(a, b, top, rgb);
        builder.addTriangle(b, a, bottom, rgb);
    });
}
