import type { Vec3 } from './geo';
import type { SolidMesh, SolidTile } from './layer-geometry';

/**
 * Groups the objects of a mesh (`objectStarts`; without them the whole mesh is one object) into square tiles of
 * `tileSize` metres by the centre of each object's bounding box, so an object is never split. Each tile keeps the
 * bounds of its objects and is shown within `maxDistance` of them.
 */
export function tileSolid(mesh: SolidMesh, tileSize: number, maxDistance: number): SolidTile[] {
    const vertexCount = mesh.positions.length / 3;
    const starts = mesh.objectStarts ?? Uint32Array.of(0);
    const tiles = new Map<string, { ranges: [number, number][]; min: Vec3; max: Vec3; vertices: number }>();
    for (let o = 0; o < starts.length; o++) {
        const from = starts[o]!;
        const to = o + 1 < starts.length ? starts[o + 1]! : vertexCount;
        if (to <= from) continue;
        const { min, max } = boundsOf(mesh.positions, from, to);
        const key = `${Math.floor((min.x + max.x) / 2 / tileSize)}:${Math.floor((min.z + max.z) / 2 / tileSize)}`;
        let tile = tiles.get(key);
        if (!tile) {
            tile = { ranges: [], min: { ...min }, max: { ...max }, vertices: 0 };
            tiles.set(key, tile);
        }
        tile.ranges.push([from, to]);
        tile.vertices += to - from;
        tile.min = { x: Math.min(tile.min.x, min.x), y: Math.min(tile.min.y, min.y), z: Math.min(tile.min.z, min.z) };
        tile.max = { x: Math.max(tile.max.x, max.x), y: Math.max(tile.max.y, max.y), z: Math.max(tile.max.z, max.z) };
    }
    return [...tiles.values()].map(({ ranges, min, max, vertices }) => {
        const positions = new Float32Array(vertices * 3);
        const colors = new Float32Array(vertices * 3);
        let offset = 0;
        for (const [from, to] of ranges) {
            positions.set(mesh.positions.subarray(from * 3, to * 3), offset);
            colors.set(mesh.colors.subarray(from * 3, to * 3), offset);
            offset += (to - from) * 3;
        }
        return { mesh: { positions, colors }, min, max, maxDistance };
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
