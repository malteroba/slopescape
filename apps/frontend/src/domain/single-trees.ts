import type { Point2 } from './feature-layers';
import type { GeoPoint } from './geo';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { DEFAULT_RENDERING_STYLE, type TreeStyle } from './rendering-style';
import { hexToRgb } from './ski-feature-style';
import { type Rgb, SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';
import type { LeafType, Tree } from './tree';

/** Corners of the crowns; low-poly like the forest canopy. */
const CROWN_SIDES = 6;
/** Trunks reach this far below the ground so that they do not float on slopes. */
const FOUNDATION_M = 1;

/** Crown radius, crown bottom and trunk width as fractions of the tree height. */
const SHAPES: Record<LeafType, { radius: number; crownBottom: number; trunkWidth: number }> = {
    needleleaved: { radius: 0.22, crownBottom: 0.2, trunkWidth: 0.05 },
    broadleaved: { radius: 0.35, crownBottom: 0.3, trunkWidth: 0.07 },
};

interface PlacedTree {
    key: string;
    at: Point2;
    leafType: LeafType;
    height?: number;
}

/**
 * Single trees and tree rows (FR-FEAT-010) as low-poly solids on the terrain: conifers as a hexagonal cone,
 * broadleaved trees as a hexagonal double pyramid, each on a trunk. Trees with unknown leaf type are conifers.
 * Heights are true metres; trees mapped without `height` get the style's default with a stable random deviation.
 * Rows are filled with trees every `rowSpacing` metres. Trees outside the terrain are skipped.
 */
export function buildTrees(trees: readonly Tree[], model: TerrainModel, style: TreeStyle = DEFAULT_RENDERING_STYLE.trees): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const builder = new SolidBuilder();
    const colors = {
        needleleaved: hexToRgb(style.colors.needleleaved),
        broadleaved: hexToRgb(style.colors.broadleaved),
    };
    for (const tree of placeTrees(trees, projection, style.rowSpacing)) {
        if (!inside(tree.at, model)) continue;
        const height = tree.height ?? defaultHeight(tree, style);
        const ground = terrainHeightAt(model, tree.at.x, tree.at.z);
        const shape = SHAPES[tree.leafType];
        const trunk = Math.max(shape.trunkWidth * height, 0.2);
        const crownBottom = ground + shape.crownBottom * height;
        const radius = shape.radius * height;
        builder.addBox(tree.at, { x: 1, z: 0 }, trunk, trunk, ground - FOUNDATION_M, crownBottom + radius * 0.1, style.colors.trunk);
        if (tree.leafType === 'needleleaved') {
            addCone(builder, tree.at, radius, crownBottom, ground + height, colors.needleleaved);
        } else {
            addDoublePyramid(builder, tree.at, radius, crownBottom, ground + height, colors.broadleaved);
        }
    }
    return builder.build();
}

function placeTrees(trees: readonly Tree[], projection: LocalProjection, rowSpacing: number): PlacedTree[] {
    const local = (point: GeoPoint): Point2 => {
        const { x, z } = projection.toLocal(point, 0);
        return { x, z };
    };
    const placed: PlacedTree[] = [];
    for (const tree of trees) {
        const details = { leafType: tree.leafType ?? 'needleleaved', ...(tree.height !== undefined && { height: tree.height }) };
        if (tree.type === 'tree') {
            placed.push({ key: tree.id, at: local(tree.position), ...details });
        } else {
            alongLine(tree.line.map(local), rowSpacing).forEach((at, i) => placed.push({ key: `${tree.id}#${i}`, at, ...details }));
        }
    }
    return placed;
}

/** `round(length / spacing)` (at least one) points evenly along the line, half a gap away from its ends. */
export function alongLine(line: readonly Point2[], spacing: number): Point2[] {
    const lengths = line.slice(1).map((p, i) => Math.hypot(p.x - line[i]!.x, p.z - line[i]!.z));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    if (line.length === 0) return [];
    if (total === 0) return [line[0]!];
    const count = Math.max(1, Math.round(total / spacing));
    const points: Point2[] = [];
    let segment = 0;
    let start = 0;
    for (let i = 0; i < count; i++) {
        const distance = ((i + 0.5) * total) / count;
        while (segment < lengths.length - 1 && start + lengths[segment]! < distance) start += lengths[segment++]!;
        const a = line[segment]!;
        const b = line[segment + 1]!;
        const t = lengths[segment]! === 0 ? 0 : (distance - start) / lengths[segment]!;
        points.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    return points;
}

function defaultHeight(tree: PlacedTree, style: TreeStyle): number {
    const base = tree.leafType === 'broadleaved' ? style.broadleavedHeight : style.needleleavedHeight;
    return base * (1 + style.heightVariation * (2 * hashString(tree.key) - 1));
}

/** Corners of the crown ring, counter-clockwise seen from above (x east, z south), so that the faces point outwards. */
function crownRing(center: Point2, radius: number, y: number): number[][] {
    return Array.from({ length: CROWN_SIDES }, (_, i) => {
        const angle = (-2 * Math.PI * i) / CROWN_SIDES;
        return [center.x + radius * Math.cos(angle), y, center.z + radius * Math.sin(angle)];
    });
}

function addCone(builder: SolidBuilder, center: Point2, radius: number, bottom: number, top: number, rgb: Rgb): void {
    const ring = crownRing(center, radius, bottom);
    const apex = [center.x, top, center.z];
    const base = [center.x, bottom, center.z];
    ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        builder.addTriangle(a, b, apex, rgb);
        builder.addTriangle(b, a, base, rgb);
    });
}

function addDoublePyramid(builder: SolidBuilder, center: Point2, radius: number, bottom: number, top: number, rgb: Rgb): void {
    const ring = crownRing(center, radius, bottom + (top - bottom) * 0.4);
    const apex = [center.x, top, center.z];
    const nadir = [center.x, bottom, center.z];
    ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        builder.addTriangle(a, b, apex, rgb);
        builder.addTriangle(b, a, nadir, rgb);
    });
}

/** Deterministic pseudo-random number in [0, 1) for a string (FNV-1a with a final mix). */
function hashString(value: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}

function inside(p: Point2, model: TerrainModel): boolean {
    const { min, max } = model.bounds;
    return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;
}
