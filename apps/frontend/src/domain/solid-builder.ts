import earcut from 'earcut';
import type { Point2 } from './feature-layers';
import type { SolidMesh } from './layer-geometry';
import type { HexColor } from './rendering-style';
import { hexToRgb } from './ski-feature-style';

/**
 * Twice the signed area in the x/z plane; negative when the ring runs counter-clockwise seen from above
 * (+y looking down, x east, z south).
 */
export function signedArea(ring: readonly Point2[]): number {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        sum += a.x * b.z - b.x * a.z;
    }
    return sum;
}

export type Rgb = readonly [number, number, number];

/**
 * Collects triangles over shared points into an indexed mesh: a point used by several triangles (with the same
 * colour) is stored once. Flat shading needs no vertex normals, so sharing is only limited by the colours.
 */
export class IndexedSolidBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];
    private readonly indices: number[] = [];

    /** Adds a point and returns its index. */
    vertex(position: readonly number[], rgb: Rgb): number {
        this.positions.push(position[0]!, position[1]!, position[2]!);
        this.colors.push(...rgb);
        return this.positions.length / 3 - 1;
    }

    /** A triangle of points added before, counter-clockwise seen from outside. */
    triangle(a: number, b: number, c: number): void {
        this.indices.push(a, b, c);
    }

    build(): SolidMesh {
        if (this.indices.length === 0) return { positions: new Float32Array(), colors: new Float32Array() };
        return {
            positions: Float32Array.from(this.positions),
            colors: Float32Array.from(this.colors),
            indices: Uint32Array.from(this.indices),
        };
    }
}

/** Collects flat-roofed prisms, cones and single triangles into one opaque mesh. */
export class SolidBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];
    private readonly objectStarts: number[] = [];

    /** Starts a new object: the triangles added from now on belong to it (see `SolidMesh.objectStarts`). */
    startObject(): void {
        const vertex = this.positions.length / 3;
        if (this.objectStarts.at(-1) !== vertex) this.objectStarts.push(vertex);
    }

    /** Walls and a flat roof; the ring may run either way round and must not be closed. */
    addPrism(footprint: readonly Point2[], bottom: number, top: number, color: HexColor): void {
        const area = signedArea(footprint);
        if (area === 0) return;
        const ring = area > 0 ? [...footprint].reverse() : footprint;
        const rgb = hexToRgb(color);
        const triangles = earcut(ring.flatMap((p) => [p.x, p.z]));
        for (let i = 0; i < triangles.length; i += 3) {
            const a = ring[triangles[i]!]!;
            let [b, c] = [ring[triangles[i + 1]!]!, ring[triangles[i + 2]!]!];
            // earcut does not guarantee the winding; the roof must face up
            if (signedArea([a, b, c]) > 0) [b, c] = [c, b];
            this.addTriangle([a.x, top, a.z], [b.x, top, b.z], [c.x, top, c.z], rgb);
        }
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i]!;
            const b = ring[(i + 1) % ring.length]!;
            this.addTriangle([a.x, bottom, a.z], [b.x, bottom, b.z], [b.x, top, b.z], rgb);
            this.addTriangle([a.x, bottom, a.z], [b.x, top, b.z], [a.x, top, a.z], rgb);
        }
    }

    /** Box around `center`, `length` along the unit vector `along` and `width` across it. */
    addBox(center: Point2, along: Point2, length: number, width: number, bottom: number, top: number, color: HexColor): void {
        const across = { x: -along.z, z: along.x };
        const l = length / 2;
        const w = width / 2;
        const corners = [
            [l, w],
            [l, -w],
            [-l, -w],
            [-l, w],
        ].map(([a, c]) => ({ x: center.x + along.x * a! + across.x * c!, z: center.z + along.z * a! + across.z * c! }));
        this.addPrism(corners, bottom, top, color);
    }

    build(): SolidMesh {
        const mesh: SolidMesh = { positions: Float32Array.from(this.positions), colors: Float32Array.from(this.colors) };
        // a start after the last triangle marks an empty object
        const starts = this.objectStarts.filter((start) => start < this.positions.length / 3);
        return starts.length > 0 ? { ...mesh, objectStarts: Uint32Array.from(starts) } : mesh;
    }

    /** Corners as `[x, y, z]`, counter-clockwise seen from the side the triangle faces. */
    addTriangle(a: readonly number[], b: readonly number[], c: readonly number[], rgb: Rgb): void {
        this.positions.push(...a, ...b, ...c);
        this.colors.push(...rgb, ...rgb, ...rgb);
    }
}
