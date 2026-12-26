import { LocalProjection } from '@/domain/geometry/local-projection';
import { MaskGrid } from '@/domain/geometry/mask-grid';
import { clipToBounds, project, withoutRepeats } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCoverFeature, LandCoverStyle } from '@/domain/map-data/land-cover';
import { gridHash } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { joinContinuing } from './cliff-faces';
import { rockColor } from './land-cover-ground';

const STEP_M = 17;
const PROBE_M = 3;
const STEEP = Math.tan((40 * Math.PI) / 180);
const SEARCH_ABOVE_M = 12;
const SEARCH_BELOW_M = 18;
const MAX_REACH_M = 45;
const MIN_REACH_M = 6;
const MIN_DROP_M = 5;
const TAPER_M = 30;
/** Rows of the face from the back of the crest to the foot, as shares of the reach. */
const ROWS = [0, 0.12, 0.42, 0.55, 1] as const;

interface Station {
    p: Point2;
    n: Point2;
    top: number;
    foot: number;
    taper: number;
}

export function buildRockFaces(
    cliffs: readonly Cliff[],
    model: TerrainModel,
    style: LandCoverStyle,
    water: readonly LandCoverFeature[],
    riverWidth: number
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const lines = joinContinuing(
        cliffs.map((cliff) => withoutRepeats(cliff.line.map((q) => projection.toLocal(q, 0)).map(({ x, z }) => ({ x, z }))))
    )
        .flatMap((line) => clipToBounds(line, model.bounds))
        .map(withoutRepeats)
        .filter((line) => line.length >= 2);
    const dry = dryGround(model, water, projection, riverWidth);
    const builder = new SolidBuilder();
    lines.forEach((line) => addFace(builder, line, model, style, dry));
    return builder.build();
}

function dryGround(model: TerrainModel, water: readonly LandCoverFeature[], projection: LocalProjection, riverWidth: number) {
    const mask = new MaskGrid(model.bounds, 5);
    const values = mask.layer(1);
    for (const f of water) {
        if (f.type === 'line') {
            if (f.kind === 'river') mask.clearAround(values, project(f.line, projection), riverWidth / 2 + mask.cellSize / 2, false);
        } else if (f.kind === 'water') {
            mask.fill(
                values,
                f.rings.map((ring) => project(ring, projection)),
                0
            );
        }
    }
    return (x: number, z: number): boolean => {
        const i = Math.round((x - mask.min.x) / mask.dx);
        const j = Math.round((z - mask.min.z) / mask.dz);
        return i >= 0 && j >= 0 && i < mask.nx && j < mask.nz && values[j * mask.nx + i]! > 0.5;
    };
}

function addFace(
    builder: SolidBuilder,
    line: readonly Point2[],
    model: TerrainModel,
    style: LandCoverStyle,
    dry: (x: number, z: number) => boolean
) {
    const stations = stationsAlong(line, model, dry);
    if (stations.length < 3) return;
    const ex = model.verticalExaggeration;
    const seedOf = (s: Station): [number, number] => [Math.round(s.p.x), Math.round(s.p.z)];
    const rows = stations.map((s, k) => {
        const at = (d: number, lift: number): [number, number, number] => {
            const x = s.p.x + s.n.x * d;
            const z = s.p.z + s.n.z * d;
            return [x, terrainHeightAt(model, x, z) + lift * ex, z];
        };
        const [sx, sz] = seedOf(s);
        const reach = s.foot - s.top;
        const crest = at(s.top, 0);
        const foot = at(s.foot, 0);
        const drop = Math.max((crest[1] - foot[1]) / ex, MIN_DROP_M);
        const relief = Math.min(Math.max(drop * 0.16, 1.8), 6) * s.taper;
        // ribs and chimneys alternate along the wall
        const rib = (k % 2 ? 0.75 : 0.05) + 0.5 * (gridHash(sx, sz, 1) - 0.3);
        const points = [at(s.top - 2 - 5 * s.taper, -1)];
        ROWS.forEach((share, r) => {
            const h = gridHash(sx, sz, 10 + r);
            const d = s.top + reach * Math.min(share + (r === 0 || r === 4 ? 0 : (h - 0.5) * 0.14), 1);
            if (r === 4) points.push(at(d + 1, -1.5));
            else {
                const out =
                    relief *
                    (r === 0 ? 0.35 + 0.9 * Math.max(rib, 0.1) : r === 1 ? 0.7 + rib : r === 2 ? 0.25 + rib * 0.9 : 0.75 + rib * 0.8);
                const ground = at(d, 0);
                const push = r === 0 ? 0 : out * 0.7;
                points.push([ground[0] + s.n.x * push, ground[1] + (out * 0.75 - (1 - s.taper) * 1.2) * ex, ground[2] + s.n.z * push]);
            }
        });
        return points;
    });
    for (let k = 0; k + 1 < rows.length; k++) {
        const a = rows[k]!;
        const b = rows[k + 1]!;
        for (let r = 0; r + 1 < a.length; r++) {
            const [p, q, u, v] = [a[r]!, b[r]!, b[r + 1]!, a[r + 1]!];
            // alternate the diagonal, so the facets do not all lean the same way
            const tris =
                gridHash(Math.round(p[0]), Math.round(p[2]), 5) < 0.5
                    ? [
                          [p, v, u],
                          [p, u, q],
                      ]
                    : [
                          [p, v, q],
                          [q, v, u],
                      ];
            for (const [i, j, m] of tris) triangle(builder, i!, j!, m!, model, style);
        }
    }
}

type V = readonly [number, number, number];

function triangle(builder: SolidBuilder, a: V, b: V, c: V, model: TerrainModel, style: LandCoverStyle): void {
    const ex = model.verticalExaggeration;
    const [ux, uy, uz] = [b[0] - a[0], (b[1] - a[1]) / ex, b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], (c[1] - a[1]) / ex, c[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (length < 1e-3) return;
    const slope = (Math.acos(Math.min(1, Math.max(-1, n[1]! / length))) * 180) / Math.PI;
    const rgb = rockColor(style, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, (a[1] + b[1] + c[1]) / 3 / ex, Math.min(slope, 75));
    if (n[1]! < 0 && slope > 100) builder.addTriangle(a, c, b, rgb);
    else builder.addTriangle(a, b, c, rgb);
}

/** Points every `STEP_M` along the line with the extent of the steep ground across it, smoothed along the line. */
function stationsAlong(line: readonly Point2[], model: TerrainModel, dry: (x: number, z: number) => boolean): Station[] {
    const length = line.slice(1).reduce((sum, b, k) => sum + Math.hypot(b.x - line[k]!.x, b.z - line[k]!.z), 0);
    const count = Math.max(3, Math.round(length / STEP_M) + 1);
    const points: Point2[] = [];
    let segment = 0;
    let before = 0;
    for (let k = 0; k < count; k++) {
        // uneven spacing: ribs of different widths
        const jitter = k === 0 || k === count - 1 ? 0 : (gridHash(Math.round(line[0]!.x), k, 3) - 0.5) * 0.6;
        const d = ((k + jitter) / (count - 1)) * length;
        for (;;) {
            const a = line[segment]!;
            const b = line[segment + 1]!;
            const l = Math.hypot(b.x - a.x, b.z - a.z);
            if (d <= before + l || segment + 2 >= line.length) {
                const t = Math.min((d - before) / l, 1);
                points.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
                break;
            }
            before += l;
            segment++;
        }
    }
    const stations = points.map((p, k) => {
        const a = points[Math.max(k - 2, 0)]!;
        const b = points[Math.min(k + 2, count - 1)]!;
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const n = { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
        const along = (k / (count - 1)) * length;
        const taper = Math.min(1, Math.min(along, length - along) / Math.min(TAPER_M, length / 2.5));
        return { p, n, ...extent(p, n, model, dry), taper };
    });
    return stations.map((s, k) => {
        const near = stations.slice(Math.max(k - 1, 0), k + 2);
        const mean = (key: 'top' | 'foot'): number => near.reduce((sum, o) => sum + o[key], 0) / near.length;
        const top = mean('top');
        return { ...s, top, foot: Math.max(top + 2, top + (Math.min(mean('foot'), s.foot + 4) - top) * (0.35 + 0.65 * s.taper)) };
    });
}

/** Where the steep ground across the line starts and ends, in metres to the lower side. */
function extent(p: Point2, n: Point2, model: TerrainModel, dry: (x: number, z: number) => boolean): { top: number; foot: number } {
    const h = (d: number): number => terrainHeightAt(model, p.x + n.x * d, p.z + n.z * d) / model.verticalExaggeration;
    let top: number | undefined;
    let foot = 0;
    for (let d = -SEARCH_ABOVE_M; d < MAX_REACH_M; d += PROBE_M) {
        const steep = (h(d) - h(d + PROBE_M)) / PROBE_M >= STEEP;
        if (top === undefined) {
            if (steep) top = d;
            else if (d > SEARCH_BELOW_M) break;
        } else if (!steep && (h(d) - h(d + 2 * PROBE_M)) / (2 * PROBE_M) < STEEP) break;
        foot = d + PROBE_M;
    }
    top ??= 0;
    foot = Math.max(top === 0 && foot > SEARCH_BELOW_M ? MIN_REACH_M : foot, top + MIN_REACH_M);
    for (let d = top; d <= foot; d += PROBE_M) if (!dry(p.x + n.x * d, p.z + n.z * d)) return { top: Math.min(top, d - 3), foot: d - 1 };
    return { top, foot };
}
