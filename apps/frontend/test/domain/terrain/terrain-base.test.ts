import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { baseYFor } from '@/domain/terrain/terrain-base';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

function vertex(positions: Float32Array, i: number): Vec3 {
    return { x: positions[i * 3]!, y: positions[i * 3 + 1]!, z: positions[i * 3 + 2]! };
}

function faceNormals(positions: Float32Array, indices: Uint32Array): Vec3[] {
    const normals: Vec3[] = [];
    for (let t = 0; t < indices.length; t += 3) {
        const a = vertex(positions, indices[t]!);
        const b = vertex(positions, indices[t + 1]!);
        const c = vertex(positions, indices[t + 2]!);
        const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
        const v = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
        normals.push({ x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x });
    }
    return normals;
}

describe('baseYFor', () => {
    it('keeps a minimum depth for flat terrain and scales with the relief', () => {
        expect(baseYFor(1000, 1010)).toBe(900);
        expect(baseYFor(1000, 3000)).toBe(700);
    });
});

describe('buildTerrainBase', () => {
    const width = 4;
    const height = 3;
    const model = buildTerrainModel(rampGrid(bbox, width, height), new HypsometricPalette());
    const { base, bounds } = model;
    const centre = { x: (bounds.min.x + bounds.max.x) / 2, z: (bounds.min.z + bounds.max.z) / 2 };

    it('places the bottom below the lowest terrain point', () => {
        expect(base.baseY).toBeLessThan(bounds.min.y);
    });

    it('creates two vertices per edge sample plus four bottom corners', () => {
        const wallVertices = 2 * (2 * width + 2 * height);
        expect(base.positions).toHaveLength((wallVertices + 4) * 3);
        expect(base.indices).toHaveLength((2 * (width - 1) + 2 * (height - 1)) * 6 + 6);
    });

    it('starts every wall at the terrain edge so the solid is watertight', () => {
        const edgeKeys = new Set<string>();
        for (let i = 0; i < width * height; i++) {
            const row = Math.floor(i / width);
            const col = i % width;
            if (row === 0 || row === height - 1 || col === 0 || col === width - 1) {
                const p = vertex(model.positions, i);
                edgeKeys.add(`${p.x},${p.y},${p.z}`);
            }
        }
        const tops = new Set<string>();
        for (let i = 0; i < base.positions.length / 3 - 4; i += 2) {
            const p = vertex(base.positions, i);
            tops.add(`${p.x},${p.y},${p.z}`);
            expect(vertex(base.positions, i + 1)).toEqual({ x: p.x, y: base.baseY, z: p.z });
        }
        expect(tops).toEqual(edgeKeys);
    });

    it('orients all faces outwards', () => {
        const normals = faceNormals(base.positions, base.indices);
        const walls = normals.slice(0, -2);
        const bottom = normals.slice(-2);

        walls.forEach((n, t) => {
            const a = vertex(base.positions, base.indices[t * 3]!);
            expect(Math.abs(n.y)).toBeLessThan(1e-6);
            expect(n.x * (a.x - centre.x) + n.z * (a.z - centre.z)).toBeGreaterThan(0);
        });
        for (const n of bottom) expect(n.y).toBeLessThan(0);
    });
});
