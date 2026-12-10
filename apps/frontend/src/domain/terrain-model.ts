import { type ElevationGrid, type Vec3, bboxCenter } from './geo';
import type { HypsometricPalette } from './hypsometric-palette';
import { LocalProjection } from './local-projection';

/** Renderer-agnostic terrain mesh made of plain typed arrays. */
export interface TerrainModel {
    positions: Float32Array;
    indices: Uint32Array;
    colors: Float32Array;
    uvs: Float32Array;
    bounds: { min: Vec3; max: Vec3 };
}

export function buildTerrainModel(grid: ElevationGrid, palette: HypsometricPalette, verticalExaggeration = 1): TerrainModel {
    const { width, height, bbox, values } = grid;
    const projection = new LocalProjection(bboxCenter(bbox));
    const count = width * height;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };

    for (let row = 0; row < height; row++) {
        const lat = bbox.maxLat - ((row + 0.5) / height) * (bbox.maxLat - bbox.minLat);
        for (let col = 0; col < width; col++) {
            const i = row * width + col;
            const lon = bbox.minLon + ((col + 0.5) / width) * (bbox.maxLon - bbox.minLon);
            const elevation = values[i]!;
            const p = projection.toLocal({ lon, lat }, elevation * verticalExaggeration);
            positions.set([p.x, p.y, p.z], i * 3);
            colors.set(palette.colorAt(elevation), i * 3);
            uvs.set([(col + 0.5) / width, 1 - (row + 0.5) / height], i * 2);
            min.x = Math.min(min.x, p.x);
            min.y = Math.min(min.y, p.y);
            min.z = Math.min(min.z, p.z);
            max.x = Math.max(max.x, p.x);
            max.y = Math.max(max.y, p.y);
            max.z = Math.max(max.z, p.z);
        }
    }

    const indices = new Uint32Array((width - 1) * (height - 1) * 6);
    let k = 0;
    for (let row = 0; row < height - 1; row++) {
        for (let col = 0; col < width - 1; col++) {
            const a = row * width + col;
            const b = a + 1;
            const c = a + width;
            const d = c + 1;
            // counter-clockwise when viewed from above (+y)
            indices.set([a, c, b, b, c, d], k);
            k += 6;
        }
    }

    return { positions, indices, colors, uvs, bounds: { min, max } };
}
