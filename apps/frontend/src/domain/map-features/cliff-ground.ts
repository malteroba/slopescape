import { LocalProjection } from '@/domain/geometry/local-projection';
import { project, withoutRepeats } from '@/domain/geometry/polyline';
import { fillEvenOdd } from '@/domain/geometry/raster-fill';
import type { Cliff } from '@/domain/map-data/cliff';
import { type BBox, type ElevationGrid, bboxCenter } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { FineSamples } from '@/domain/terrain/terrain-mesh';

/** Reach of the rock to the lower side of a cliff line, and at least this many terrain samples. */
const LOWER_M = 28;
const MIN_LOWER_SAMPLES = 1.6;
/** Reach to the upper side in samples: just enough that the crest is not lost between two samples. */
const UPPER_SAMPLES = 0.6;
/** The mesh follows the ground closely this far to the upper side, so that the crest stays an edge. */
const FINE_UPPER_M = 22;

/** Marks the terrain samples that are rock along the cliffs with `value`. */
export function markCliffs(target: Uint8Array, cliffs: readonly Cliff[], bbox: BBox, width: number, height: number, value: number): void {
    markBands(target, cliffs, bbox, width, height, UPPER_SAMPLES, 0, value);
}

/** The samples along the cliffs, which the low-poly mesh follows within `errorM`; `undefined` without cliffs. */
export function cliffFineSamples(
    { bbox, width, height }: ElevationGrid,
    cliffs: readonly Cliff[],
    errorM: number
): FineSamples | undefined {
    if (cliffs.length === 0) return undefined;
    const mask = new Uint8Array(width * height);
    markBands(mask, cliffs, bbox, width, height, UPPER_SAMPLES, FINE_UPPER_M, 1);
    return { mask, errorM };
}

function markBands(
    target: Uint8Array,
    cliffs: readonly Cliff[],
    bbox: BBox,
    width: number,
    height: number,
    minUpperSamples: number,
    upperM: number,
    value: number
): void {
    const projection = new LocalProjection(bboxCenter(bbox));
    const { x, z } = projection.toLocal({ lon: bbox.maxLon, lat: bbox.minLat }, 0);
    const cellX = (2 * x) / width;
    const cellZ = (2 * z) / height;
    const cell = Math.max(cellX, cellZ);
    // the samples are the pixel centres of an image spanning the box
    const toSamples = (p: Point2): Point2 => ({ x: p.x / cellX + width / 2 - 0.5, z: p.z / cellZ + height / 2 - 0.5 });
    for (const cliff of cliffs) {
        const line = withoutRepeats(project(cliff.line, projection));
        if (line.length < 2) continue;
        const bands = bandPolygons(line, Math.max(LOWER_M, MIN_LOWER_SAMPLES * cell), Math.max(upperM, minUpperSamples * cell));
        for (const polygon of bands) fillEvenOdd(target, width, height, [polygon.map(toSamples)], value);
    }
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

function samePoint(a: Point2, b: Point2): boolean {
    return Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
}
