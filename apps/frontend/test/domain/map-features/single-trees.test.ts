import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Tree } from '@/domain/map-data/tree';
import { alongLine, buildTrees } from '@/domain/map-features/single-trees';
import { hexToRgb } from '@/domain/shared/color';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const size = 9;
const grid: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: Float32Array.from({ length: size * size }, (_, i) => 1000 + (i % size) * 50),
    minElevation: 1000,
    maxElevation: 1400,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = DEFAULT_RENDERING_STYLE.trees;
const position = { lon: 9.885, lat: 47.3 };
const { x, z } = new LocalProjection(model.origin).toLocal(position, 0);
const ground = terrainHeightAt(model, x, z);

type Vec = [number, number, number];
type Triangle = [Vec, Vec, Vec];

function triangles(mesh: SolidMesh): Triangle[] {
    const result: Triangle[] = [];
    for (let i = 0; i < mesh.positions.length; i += 9) {
        const p = Array.from(mesh.positions.slice(i, i + 9));
        result.push([p.slice(0, 3), p.slice(3, 6), p.slice(6, 9)] as Triangle);
    }
    return result;
}

const heights = (mesh: SolidMesh): number[] => triangles(mesh).flatMap((t) => t.map((p) => p[1]));
const colors = (mesh: SolidMesh): Set<string> => {
    const result = new Set<string>();
    for (let i = 0; i < mesh.colors.length; i += 3) result.add(Array.from(mesh.colors.slice(i, i + 3)).join());
    return result;
};
const tree = (extra: Partial<Tree> = {}): Tree => ({ id: 'node/1', type: 'tree', position, ...extra }) as Tree;

describe('buildTrees (FR-FEAT-010)', () => {
    it('puts a tree of its mapped height on the ground', () => {
        const mesh = buildTrees([tree({ height: 20 })], model, style);

        expect(Math.max(...heights(mesh))).toBeCloseTo(ground + 20, 3);
        expect(Math.min(...heights(mesh))).toBeCloseTo(ground - 1, 3);
    });

    it('colours crowns by leaf type and treats unknown leaf types as conifers', () => {
        const rgb = (hex: number): string => Array.from(Float32Array.from(hexToRgb(hex))).join();
        const conifer = colors(buildTrees([tree()], model, style));
        const broadleaf = colors(buildTrees([tree({ leafType: 'broadleaved' })], model, style));

        expect(conifer).toEqual(new Set([rgb(style.colors.needleleaved), rgb(style.colors.trunk)]));
        expect(broadleaf).toEqual(new Set([rgb(style.colors.broadleaved), rgb(style.colors.trunk)]));
    });

    it('gives trees without height a stable default height within the variation', () => {
        const top = (mesh: SolidMesh): number => Math.max(...heights(mesh)) - ground;
        const first = top(buildTrees([tree()], model, style));

        expect(top(buildTrees([tree()], model, style))).toBe(first);
        expect(first).toBeGreaterThanOrEqual(style.needleleavedHeight * (1 - style.heightVariation) - 1e-3);
        expect(first).toBeLessThanOrEqual(style.needleleavedHeight * (1 + style.heightVariation) + 1e-3);
    });

    it.each(['needleleaved', 'broadleaved'] as const)('builds closed %s crowns facing outwards', (leafType) => {
        const mesh = buildTrees([tree({ leafType, height: 15 })], model, style);
        const crown = triangles(mesh);
        const key = (p: Vec): string => p.map((v) => v.toFixed(4)).join();
        const edges = new Map<string, number>();
        for (const t of crown) {
            for (let i = 0; i < 3; i++) {
                const edge = `${key(t[i]!)}>${key(t[(i + 1) % 3]!)}`;
                edges.set(edge, (edges.get(edge) ?? 0) + 1);
            }
        }
        const trunkBottom = ground - 1;
        const unmatched = [...edges.keys()].filter((edge) => {
            const [a, b] = edge.split('>');
            return !edges.has(`${b}>${a}`);
        });

        // only the open bottom of the trunk is not closed
        expect(unmatched.every((edge) => edge.split('>').every((p) => Math.abs(Number(p.split(',')[1]) - trunkBottom) < 1e-3))).toBe(true);
        expect([...edges.values()].every((count) => count === 1)).toBe(true);
        for (const [a, b, c] of crown) {
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
            const centre = [(a[0] + b[0] + c[0]) / 3 - x, (a[2] + b[2] + c[2]) / 3 - z];
            const outward = normal[0]! * centre[0]! + normal[2]! * centre[1]!;
            // side faces point away from the stem; horizontal faces have no horizontal component
            expect(outward).toBeGreaterThanOrEqual(-1e-6);
        }
    });

    it('fills tree rows every rowSpacing metres', () => {
        const row: Tree = {
            id: 'way/2',
            type: 'row',
            line: [position, { lon: position.lon + 0.00053, lat: position.lat }],
        };
        const single = triangles(buildTrees([tree()], model, style)).length;

        const count = triangles(buildTrees([row], model, { ...style, rowSpacing: 8 })).length / single;

        expect(count).toBe(5);
    });

    it('skips trees outside the terrain', () => {
        const mesh = buildTrees([tree({ position: { lon: 10.5, lat: 47.3 } } as Partial<Tree>)], model, style);

        expect(mesh.positions).toHaveLength(0);
    });
});

describe('alongLine', () => {
    it('spaces points evenly, half a gap from the ends', () => {
        const points = alongLine(
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
                { x: 10, z: 10 },
            ],
            5
        );

        expect(points).toEqual([
            { x: 2.5, z: 0 },
            { x: 7.5, z: 0 },
            { x: 10, z: 2.5 },
            { x: 10, z: 7.5 },
        ]);
    });

    it('puts at least one tree on short rows', () => {
        expect(
            alongLine(
                [
                    { x: 0, z: 0 },
                    { x: 2, z: 0 },
                ],
                8
            )
        ).toEqual([{ x: 1, z: 0 }]);
    });
});
