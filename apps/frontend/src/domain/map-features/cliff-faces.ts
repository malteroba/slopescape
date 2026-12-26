import { LocalProjection } from '@/domain/geometry/local-projection';
import { ISO, MaskGrid } from '@/domain/geometry/mask-grid';
import { clipToBounds, project, withoutRepeats } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { hexToRgb } from '@/domain/shared/color';
import { gridHash } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import { type CliffStyle, DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { buildDrapedSolid } from '@/domain/terrain/draped-mask';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

/** Mask cells per band width; finer cells follow the line more closely. */
const CELLS_PER_WIDTH = 3;
/** Reach of the band to the upper side of the line, as a share of its reach to the lower side. */
const UPPER_SHARE = 0.25;
/** Smallest gap for a river, in mask cells: narrower ones could close between the grid points. */
const MIN_RIVER_CELLS = 1.2;
/** Remains of a band beside the water with fewer mask points than this are dropped. */
const MIN_REMAINS_POINTS = 3;
/** Height of the band at its edge, as a share of `height`. */
const EDGE_SHARE = 0.5;
const WALL_SHADE = 0.8;
/** Walls reach this far (true metres) below the ground so that they do not float on slopes. */
const FOUNDATION_M = 1;

/**
 * Cliffs (FR-FEAT-012) as a flat rock band draped on the terrain along their line, the top edge of the face. By OSM
 * convention the lower side lies to the right of the line direction; the band reaches `width` true metres there
 * and a quarter of that to the upper side. Like the forest canopy, the band is rasterised into a mask (a union of
 * rectangles along the segments and wedges at the bends), smoothed and traced into one closed solid of about
 * `height` true metres above the ground. Bends, rings and cliffs split into several ways thus need no special
 * treatment. Parts outside the terrain are left out, as well as the water areas and rivers of `water`: in a gorge the bands
 * of both sides would cover the river.
 */
export function buildCliffFaces(
    cliffs: readonly Cliff[],
    model: TerrainModel,
    style: CliffStyle = DEFAULT_RENDERING_STYLE.cliffs,
    water: readonly LandCoverFeature[] = [],
    riverWidth: number = DEFAULT_RENDERING_STYLE.water.riverWidth
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const projected = cliffs.map((cliff) =>
        withoutRepeats(cliff.line.map((point) => projection.toLocal(point, 0)).map(({ x, z }) => ({ x, z })))
    );
    const lines = joinContinuing(projected)
        .flatMap((line) => clipToBounds(line, model.bounds))
        .map(withoutRepeats)
        .filter((line) => line.length >= 2);
    if (lines.length === 0) return new SolidBuilder().build();

    const mask = new MaskGrid(model.bounds, style.width / CELLS_PER_WIDTH);
    const lower = Math.max(style.width, 2 * mask.cellSize);
    const upper = Math.max(UPPER_SHARE * lower, mask.cellSize / 2);
    const values = mask.layer(0);
    for (const line of lines) {
        for (const polygon of bandPolygons(line, lower, upper)) mask.fill(values, [polygon], 1);
    }
    mask.blur(values);
    clearWater(mask, values, water, projection, riverWidth);

    return buildDrapedSolid(mask, values, model, {
        height: (i, j) => style.height * (1 + style.heightVariation * (2 * gridHash(i, j, 2) - 1)),
        edgeHeight: EDGE_SHARE * style.height,
        foundation: FOUNDATION_M,
        color: hexToRgb(style.color),
        // per-cell brightness shows the regular mask grid as a checkerboard on the flat band; off by default
        shade: (i, j) => 1 + style.shadeVariation * (2 * gridHash(i, j, 3) - 1),
        wallShade: WALL_SHADE,
    });
}

/** Clears the mask where water areas and rivers are drawn. */
function clearWater(
    mask: MaskGrid,
    values: Float32Array,
    water: readonly LandCoverFeature[],
    projection: LocalProjection,
    riverWidth: number
): void {
    const halfWidth = Math.max(riverWidth, MIN_RIVER_CELLS * mask.cellSize) / 2;
    for (const feature of water) {
        if (feature.type === 'line') {
            if (feature.kind === 'river') mask.clearAround(values, project(feature.line, projection), halfWidth, false);
        } else if (feature.kind === 'water') {
            const rings = feature.rings.map((ring) => project(ring, projection));
            mask.fill(values, rings, 0);
        }
    }
    if (water.length > 0) mask.removeSmallPatches(values, ISO, MIN_REMAINS_POINTS * mask.dx * mask.dz);
}

/**
 * Polygons whose union is the band around the line: `lower` to the right (the lower side), `upper` to the left. A
 * rectangle per segment, and at every inner vertex two wedges that close the gap on the outside of the bend.
 */
export function bandPolygons(line: readonly Point2[], lower: number, upper: number): Point2[][] {
    // x east, z south: turning the direction (dx, dz) clockwise on the map gives the lower side (-dz, dx)
    const downs = line.slice(1).map((b, k) => {
        const a = line[k]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        return { x: -(b.z - a.z) / length, z: (b.x - a.x) / length };
    });
    const at = (p: Point2, n: Point2, distance: number): Point2 => ({ x: p.x + n.x * distance, z: p.z + n.z * distance });
    const polygons = downs.map((n, k) => {
        const a = line[k]!;
        const b = line[k + 1]!;
        return [at(a, n, lower), at(b, n, lower), at(b, n, -upper), at(a, n, -upper)];
    });
    const closed = line.length > 3 && samePoint(line[0]!, line.at(-1)!);
    const joints = downs.slice(1).map((n, k) => ({ v: line[k + 1]!, n1: downs[k]!, n2: n }));
    if (closed) joints.push({ v: line[0]!, n1: downs.at(-1)!, n2: downs[0]! });
    for (const { v, n1, n2 } of joints) {
        polygons.push([at(v, n1, lower), v, at(v, n2, lower)], [at(v, n1, -upper), v, at(v, n2, -upper)]);
    }
    return polygons;
}

/** Joins lines where one ends at the start of another (OSM splits long cliffs), so that their bends are closed too. */
export function joinContinuing(lines: readonly Point2[][]): Point2[][] {
    const key = (p: Point2): string => `${p.x},${p.z}`;
    const remaining = new Set(lines.filter((line) => line.length >= 2));
    const byStart = new Map<string, Point2[][]>();
    for (const line of remaining) byStart.set(key(line[0]!), [...(byStart.get(key(line[0]!)) ?? []), line]);
    const ends = new Set([...remaining].filter((line) => !samePoint(line[0]!, line.at(-1)!)).map((line) => key(line.at(-1)!)));
    const take = (line: Point2[]): void => {
        remaining.delete(line);
        byStart.set(
            key(line[0]!),
            byStart.get(key(line[0]!))!.filter((l) => l !== line)
        );
    };
    const result: Point2[][] = [];
    // start chains at lines nothing leads into, then pick up what is left (rings)
    const starts = [...remaining].filter((line) => !ends.has(key(line[0]!)));
    for (const start of [...starts, ...remaining]) {
        if (!remaining.has(start)) continue;
        take(start);
        const joined = [...start];
        for (;;) {
            if (joined.length > 2 && samePoint(joined.at(-1)!, joined[0]!)) break;
            const next = byStart.get(key(joined.at(-1)!))?.[0];
            if (!next) break;
            take(next);
            joined.push(...next.slice(1));
        }
        result.push(joined);
    }
    return result;
}

function samePoint(a: Point2, b: Point2): boolean {
    return Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
}
