import { describe, expect, it } from 'vitest';
import { signedArea } from '@/domain/geometry/polygon-2d';
import { PolygonMesh } from '@/domain/geometry/polygon-mesh';
import type { Point2 } from '@/domain/shared/point';

const outer: Point2[] = [
    { x: 0, z: 0 },
    { x: 0, z: 100 },
    { x: 60, z: 90 },
    { x: 120, z: 100 },
    { x: 100, z: 0 },
];
const hole: Point2[] = [
    { x: 40, z: 40 },
    { x: 60, z: 40 },
    { x: 50, z: 60 },
];
/** Points spread over the box around the polygon, some of them outside it or in the hole. */
const candidates: Point2[] = Array.from({ length: 80 }, (_, k) => ({ x: (k * 37.7) % 125, z: (k * 61.3) % 105 }));
const polygonArea = (Math.abs(signedArea(outer)) - Math.abs(signedArea(hole))) / 2;

const build = (): PolygonMesh => new PolygonMesh([outer, hole], candidates, () => candidates.keys());

function insertAll(mesh: PolygonMesh): number {
    let inserted = 0;
    candidates.forEach((_, id) => {
        if (mesh.isOpen(id) && mesh.insert(id) !== undefined) inserted++;
    });
    return inserted;
}

const triangleList = (mesh: PolygonMesh): Point2[][] =>
    Array.from({ length: mesh.triangles.length / 3 }, (_, t) => [0, 1, 2].map((k) => mesh.points[mesh.triangles[3 * t + k]!]!));

describe('PolygonMesh', () => {
    it('covers the polygon without its hole, all triangles facing up', () => {
        const mesh = build();
        const inserted = insertAll(mesh);
        const areas = triangleList(mesh).map((t) => -signedArea(t) / 2);

        expect(inserted).toBeGreaterThan(40);
        expect(mesh.points).toHaveLength(outer.length + hole.length + inserted);
        expect(Math.min(...areas)).toBeGreaterThan(0);
        expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(polygonArea, 6);
    });

    it('keeps exactly the edges of the rings as its boundary', () => {
        const mesh = build();
        insertAll(mesh);

        expect(mesh.halfedges.filter((opposite) => opposite < 0)).toHaveLength(outer.length + hole.length);
        mesh.halfedges.forEach((opposite, e) => {
            if (opposite >= 0) expect(mesh.halfedges[opposite]).toBe(e);
        });
    });

    it('meets the Delaunay criterion across every inner edge', () => {
        const mesh = build();
        insertAll(mesh);
        const point = (e: number): Point2 => mesh.points[mesh.triangles[e]!]!;
        const angleAt = (p: Point2, a: Point2, b: Point2): number => {
            const [ux, uz, vx, vz] = [a.x - p.x, a.z - p.z, b.x - p.x, b.z - p.z];
            return Math.atan2(Math.abs(ux * vz - uz * vx), ux * vx + uz * vz);
        };
        mesh.halfedges.forEach((opposite, e) => {
            if (opposite < 0) return;
            const across = (edge: number): Point2 => point(edge - (edge % 3) + ((edge + 2) % 3));
            const angles = angleAt(across(e), point(e), point(opposite)) + angleAt(across(opposite), point(e), point(opposite));
            expect(angles).toBeLessThan(Math.PI + 1e-6);
        });
    });

    it('leaves out candidates outside the polygon and in its hole', () => {
        const points = [
            { x: 50, z: 45 },
            { x: 200, z: 50 },
            { x: 20, z: 50 },
        ];
        const mesh = new PolygonMesh([outer, hole], points, () => points.keys());

        expect(points.map((_, id) => mesh.isOpen(id))).toEqual([false, false, true]);
    });

    it('locates a candidate in its triangle', () => {
        const mesh = build();
        const id = candidates.findIndex((_, k) => mesh.isOpen(k));
        const { corners, weights } = mesh.locate(id);

        expect(Math.min(...weights)).toBeGreaterThanOrEqual(0);
        expect(corners.reduce((sum, corner, k) => sum + weights[k]! * mesh.points[corner]!.x, 0)).toBeCloseTo(candidates[id]!.x, 6);
    });
});
