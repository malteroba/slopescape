import type { AvalancheBarrier } from './avalanche-barrier';
import { type Point2, clipToBounds, densify } from './feature-layers';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { type AvalancheBarrierStyle, DEFAULT_RENDERING_STYLE } from './rendering-style';
import { hexToRgb } from './ski-feature-style';
import { type Rgb, SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Longest wall piece; shorter pieces follow the terrain more closely. */
const MAX_PIECE_M = 5;
/** Walls reach this far below the ground so that they do not float on slopes. */
const FOUNDATION_M = 1;
/** Limits the corner offset at sharp bends to this multiple of half the thickness. */
const MAX_MITER = 3;

type Vec3 = readonly [number, number, number];

/**
 * Avalanche barriers (FR-FEAT-011) as closed walls of `thickness` along their line, `height` true metres above the
 * terrain. The line is split into pieces of at most 5 m so that the wall follows the ground; parts outside the terrain
 * are left out.
 */
export function buildAvalancheBarrierWalls(
    barriers: readonly AvalancheBarrier[],
    model: TerrainModel,
    style: AvalancheBarrierStyle = DEFAULT_RENDERING_STYLE.avalancheBarriers
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const builder = new SolidBuilder();
    const rgb = hexToRgb(style.color);
    for (const barrier of barriers) {
        const line = withoutRepeats(
            barrier.line.map((point) => {
                const { x, z } = projection.toLocal(point, 0);
                return { x, z };
            })
        );
        for (const piece of clipToBounds(line, model.bounds)) {
            const run = withoutRepeats(densify(piece, MAX_PIECE_M));
            if (run.length < 2) continue;
            builder.startObject();
            addWall(builder, run, model, style, rgb);
        }
    }
    return builder.build();
}

function withoutRepeats(line: readonly Point2[]): Point2[] {
    return line.filter((p, i) => {
        const before = line[i - 1];
        return before === undefined || before.x !== p.x || before.z !== p.z;
    });
}

function addWall(builder: SolidBuilder, line: readonly Point2[], model: TerrainModel, style: AvalancheBarrierStyle, rgb: Rgb): void {
    const half = style.thickness / 2;
    const corners = line.map((p, i) => {
        const offset = miterOffset(line[i - 1], p, line[i + 1], half);
        const ground = terrainHeightAt(model, p.x, p.z);
        const bottom = ground - FOUNDATION_M;
        const top = ground + style.height;
        const left = { x: p.x + offset.x, z: p.z + offset.z };
        const right = { x: p.x - offset.x, z: p.z - offset.z };
        return {
            leftBottom: [left.x, bottom, left.z] as Vec3,
            leftTop: [left.x, top, left.z] as Vec3,
            rightBottom: [right.x, bottom, right.z] as Vec3,
            rightTop: [right.x, top, right.z] as Vec3,
            across: offset,
        };
    });
    for (let i = 1; i < corners.length; i++) {
        const a = corners[i - 1]!;
        const b = corners[i]!;
        const across = { x: a.across.x + b.across.x, z: a.across.z + b.across.z };
        addQuad(builder, [a.leftBottom, b.leftBottom, b.leftTop, a.leftTop], [across.x, 0, across.z], rgb);
        addQuad(builder, [a.rightBottom, b.rightBottom, b.rightTop, a.rightTop], [-across.x, 0, -across.z], rgb);
        addQuad(builder, [a.leftTop, b.leftTop, b.rightTop, a.rightTop], [0, 1, 0], rgb);
    }
    const first = corners[0]!;
    const last = corners.at(-1)!;
    const start = direction(line[0]!, line[1]!);
    const end = direction(line.at(-2)!, line.at(-1)!);
    addQuad(builder, [first.leftBottom, first.rightBottom, first.rightTop, first.leftTop], [-start.x, 0, -start.z], rgb);
    addQuad(builder, [last.leftBottom, last.rightBottom, last.rightTop, last.leftTop], [end.x, 0, end.z], rgb);
}

/** Offset of the left wall face at `p`: perpendicular to the line, mitred at bends. */
function miterOffset(before: Point2 | undefined, p: Point2, after: Point2 | undefined, half: number): Point2 {
    const normals = [before && direction(before, p), after && direction(p, after)]
        .filter((d): d is Point2 => d !== undefined)
        .map((d) => ({ x: -d.z, z: d.x }));
    const sum = normals.reduce((s, n) => ({ x: s.x + n.x, z: s.z + n.z }), { x: 0, z: 0 });
    const length = Math.hypot(sum.x, sum.z);
    const normal = length === 0 ? normals[0]! : { x: sum.x / length, z: sum.z / length };
    // the face stays `half` away from both pieces: scale by 1 / cos of half the bend angle
    const cos = normal.x * normals[0]!.x + normal.z * normals[0]!.z;
    const scale = half * Math.min(1 / Math.max(cos, 1e-6), MAX_MITER);
    return { x: normal.x * scale, z: normal.z * scale };
}

function direction(a: Point2, b: Point2): Point2 {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}

/** Two triangles of the quad `a b c d`, wound so that they face along `outward`. */
function addQuad(builder: SolidBuilder, [a, b, c, d]: readonly Vec3[], outward: Vec3, rgb: Rgb): void {
    const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]];
    const v = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
    const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const facing = normal[0]! * outward[0] + normal[1]! * outward[1] + normal[2]! * outward[2];
    if (facing >= 0) {
        builder.addTriangle(a!, b!, c!, rgb);
        builder.addTriangle(a!, c!, d!, rgb);
    } else {
        builder.addTriangle(a!, c!, b!, rgb);
        builder.addTriangle(a!, d!, c!, rgb);
    }
}
