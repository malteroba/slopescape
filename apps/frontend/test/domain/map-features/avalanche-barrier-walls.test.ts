import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { AvalancheBarrier } from '@/domain/map-data/avalanche-barrier';
import { buildAvalancheBarrierWalls } from '@/domain/map-features/avalanche-barrier-walls';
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
const style = DEFAULT_RENDERING_STYLE.avalancheBarriers;
const projection = new LocalProjection(model.origin);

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

const barrier = (line: AvalancheBarrier['line']): AvalancheBarrier => ({ id: 'way/1', line });
const bent = barrier([
    { lon: 9.885, lat: 47.3 },
    { lon: 9.8853, lat: 47.3 },
    { lon: 9.8855, lat: 47.3002 },
]);

describe('buildAvalancheBarrierWalls (FR-FEAT-011)', () => {
    it('stands height metres above the ground along the whole line', () => {
        const mesh = buildAvalancheBarrierWalls([bent], model, style);
        const corners = triangles(mesh).flat();
        const above = corners.map(([x, y, z]) => y - terrainHeightAt(model, x, z));

        expect(Math.max(...above)).toBeCloseTo(style.height, 1);
        expect(Math.min(...above)).toBeCloseTo(-1, 1);
        expect(above.every((h) => Math.abs(h - style.height) < 0.1 || Math.abs(h + 1) < 0.1)).toBe(true);
    });

    it('uses the style colour', () => {
        const mesh = buildAvalancheBarrierWalls([bent], model, style);
        const expected = Array.from(Float32Array.from(hexToRgb(style.color))).join();
        const colors = new Set<string>();
        for (let i = 0; i < mesh.colors.length; i += 3) colors.add(Array.from(mesh.colors.slice(i, i + 3)).join());

        expect(colors).toEqual(new Set([expected]));
    });

    it('builds a closed wall of the style thickness facing outwards', () => {
        const straight = barrier([
            { lon: 9.885, lat: 47.3 },
            { lon: 9.8853, lat: 47.3 },
        ]);
        const mesh = triangles(buildAvalancheBarrierWalls([straight, bent], model, style));
        const key = (p: Vec): string => p.map((v) => v.toFixed(4)).join();
        const edges = new Map<string, number>();
        for (const t of mesh) {
            for (let i = 0; i < 3; i++) {
                const edge = `${key(t[i]!)}>${key(t[(i + 1) % 3]!)}`;
                edges.set(edge, (edges.get(edge) ?? 0) + 1);
            }
        }
        const unmatched = [...edges.keys()].filter((edge) => {
            const [a, b] = edge.split('>');
            return !edges.has(`${b}>${a}`);
        });
        const { z: lineZ } = projection.toLocal({ lon: 9.885, lat: 47.3 }, 0);
        const straightMesh = triangles(buildAvalancheBarrierWalls([straight], model, style));
        const zs = straightMesh.flat().map((p) => p[2]);

        // only the open bottom below the ground is not closed
        expect(unmatched.length).toBeGreaterThan(0);
        expect(
            unmatched.every((edge) =>
                edge.split('>').every((p) => {
                    const [px, py, pz] = p.split(',').map(Number) as Vec;
                    return Math.abs(py - (terrainHeightAt(model, px, pz) - 1)) < 1e-2;
                })
            )
        ).toBe(true);
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(style.thickness, 3);
        for (const [a, b, c] of straightMesh) {
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
            const sideOffset = (a[2] + b[2] + c[2]) / 3 - lineZ;
            // long faces point away from the centre line
            if (Math.abs(normal[0]!) < 1e-9 && Math.abs(normal[1]!) < 1e-9) expect(normal[2]! * sideOffset).toBeGreaterThan(0);
        }
    });

    it('skips barriers outside the terrain and cuts them at its edge', () => {
        const outside = buildAvalancheBarrierWalls(
            [
                barrier([
                    { lon: 10.5, lat: 47.3 },
                    { lon: 10.6, lat: 47.3 },
                ]),
            ],
            model,
            style
        );
        const crossing = buildAvalancheBarrierWalls(
            [
                barrier([
                    { lon: 9.92, lat: 47.3 },
                    { lon: 9.95, lat: 47.3 },
                ]),
            ],
            model,
            style
        );
        const maxX = Math.max(...triangles(crossing).flatMap((t) => t.map((p) => p[0])));

        expect(outside.positions).toHaveLength(0);
        expect(crossing.positions.length).toBeGreaterThan(0);
        expect(projection.toLocal({ lon: 9.95, lat: 47.3 }, 0).x).toBeGreaterThan(model.bounds.max.x);
        expect(maxX).toBeLessThanOrEqual(model.bounds.max.x + style.thickness);
    });
});
