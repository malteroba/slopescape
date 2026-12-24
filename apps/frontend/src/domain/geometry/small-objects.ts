import type { Vec3 } from '@/domain/shared/geo';
import type { SolidMesh, SolidTile } from './solid-mesh';

/**
 * How far from the camera an object stays visible: a fixed distance, or a distance per metre of the object's size
 * (the largest extent of its bounding box), so larger objects stay longer – roughly a minimum size on screen.
 */
export type ObjectRange = { distance: number } | { distancePerMetre: number };

/**
 * Groups the objects of a mesh (`objectStarts`; without them the whole mesh is one object) into square tiles of
 * `tileSize` metres by the centre of each object's bounding box, so an object is never split. With a size-dependent
 * range, objects are also grouped by size class (powers of two), so that small objects of a tile can vanish before
 * its large ones. Each tile keeps the bounds of its objects and the range of its largest one.
 */
export function tileSolid(mesh: SolidMesh, tileSize: number, range: ObjectRange): SolidTile[] {
    const vertexCount = mesh.positions.length / 3;
    const starts = mesh.objectStarts ?? Uint32Array.of(0);
    const tiles = new Map<string, { ranges: [number, number][]; min: Vec3; max: Vec3; vertices: number; size: number }>();
    for (let o = 0; o < starts.length; o++) {
        const from = starts[o]!;
        const to = o + 1 < starts.length ? starts[o + 1]! : vertexCount;
        if (to <= from) continue;
        const { min, max } = boundsOf(mesh.positions, from, to);
        const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z);
        const sizeClass = 'distancePerMetre' in range ? Math.floor(Math.log2(Math.max(size, 1))) : 0;
        const key = `${Math.floor((min.x + max.x) / 2 / tileSize)}:${Math.floor((min.z + max.z) / 2 / tileSize)}:${sizeClass}`;
        let tile = tiles.get(key);
        if (!tile) {
            tile = { ranges: [], min: { ...min }, max: { ...max }, vertices: 0, size: 0 };
            tiles.set(key, tile);
        }
        tile.ranges.push([from, to]);
        tile.vertices += to - from;
        tile.size = Math.max(tile.size, size);
        tile.min = { x: Math.min(tile.min.x, min.x), y: Math.min(tile.min.y, min.y), z: Math.min(tile.min.z, min.z) };
        tile.max = { x: Math.max(tile.max.x, max.x), y: Math.max(tile.max.y, max.y), z: Math.max(tile.max.z, max.z) };
    }
    return [...tiles.values()].map(({ ranges, min, max, vertices, size }) => {
        const positions = new Float32Array(vertices * 3);
        const colors = new Float32Array(vertices * 3);
        let offset = 0;
        for (const [from, to] of ranges) {
            positions.set(mesh.positions.subarray(from * 3, to * 3), offset);
            colors.set(mesh.colors.subarray(from * 3, to * 3), offset);
            offset += (to - from) * 3;
        }
        const maxDistance = 'distance' in range ? range.distance : size * range.distancePerMetre;
        // the tiles keep the mesh's snow
        return { mesh: { positions, colors, ...(mesh.snow && { snow: mesh.snow }) }, min, max, maxDistance };
    });
}

/** Whether the camera is within the tile's `maxDistance` of its bounds (NFR-PERF-005). */
export function isTileInRange(tile: SolidTile, camera: Vec3): boolean {
    const dx = Math.max(tile.min.x - camera.x, 0, camera.x - tile.max.x);
    const dy = Math.max(tile.min.y - camera.y, 0, camera.y - tile.max.y);
    const dz = Math.max(tile.min.z - camera.z, 0, camera.z - tile.max.z);
    return dx * dx + dy * dy + dz * dz <= tile.maxDistance * tile.maxDistance;
}

function boundsOf(positions: Float32Array, from: number, to: number): { min: Vec3; max: Vec3 } {
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let v = from; v < to; v++) {
        const x = positions[v * 3]!;
        const y = positions[v * 3 + 1]!;
        const z = positions[v * 3 + 2]!;
        min.x = Math.min(min.x, x);
        min.y = Math.min(min.y, y);
        min.z = Math.min(min.z, z);
        max.x = Math.max(max.x, x);
        max.y = Math.max(max.y, y);
        max.z = Math.max(max.z, z);
    }
    return { min, max };
}
