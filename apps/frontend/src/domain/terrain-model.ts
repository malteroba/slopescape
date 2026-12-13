import { type ElevationGrid, type GeoPoint, type Vec3, bboxCenter } from './geo';
import type { HypsometricPalette } from './hypsometric-palette';
import { LocalProjection } from './local-projection';
import { type TerrainBase, baseYFor, buildTerrainBase } from './terrain-base';

/**
 * Renderer-agnostic terrain mesh made of plain typed arrays.
 * Vertices form a regular `width × height` grid, row-major from north-west to south-east,
 * so x is linear in the column and z is linear in the row.
 */
export interface TerrainModel {
    width: number;
    height: number;
    positions: Float32Array;
    indices: Uint32Array;
    colors: Float32Array;
    /** Texture coordinates of the cell centres: a texture exactly covering the bbox lines up with the samples. */
    uvs: Float32Array;
    verticalExaggeration: number;
    /** Geographic origin of the local frame (see `LocalProjection`). */
    origin: GeoPoint;
    /** Surface bounds; the base extends below `bounds.min.y`. */
    bounds: { min: Vec3; max: Vec3 };
    /** Side walls and bottom that turn the surface into a closed solid. */
    base: TerrainBase;
}

export function buildTerrainModel(grid: ElevationGrid, palette: HypsometricPalette, verticalExaggeration = 1): TerrainModel {
    const { width, height, bbox, values } = grid;
    const origin = bboxCenter(bbox);
    const projection = new LocalProjection(origin);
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
            if (splitsNorthWestToSouthEast(values, width, height, col, row)) indices.set([a, c, d, a, d, b], k);
            else indices.set([a, c, b, b, c, d], k);
            k += 6;
        }
    }

    const base = buildTerrainBase(width, height, positions, baseYFor(min.y, max.y));
    return { width, height, positions, indices, colors, uvs, verticalExaggeration, origin, bounds: { min, max }, base };
}

/** Catmull-Rom weights at the middle between the two inner of four equally spaced samples. */
const MIDDLE_WEIGHTS = [-1 / 16, 9 / 16, 9 / 16, -1 / 16] as const;

/**
 * Whether the cell (`col`, `row`) is split along its NW–SE diagonal instead of NE–SW: the diagonal whose midpoint
 * height lies closer to a bicubic estimate of the cell centre from the 4 × 4 samples around it. Ridges and gullies
 * running diagonally through the cell then follow a triangle edge instead of zigzagging across the cells.
 */
function splitsNorthWestToSouthEast(values: Float32Array, width: number, height: number, col: number, row: number): boolean {
    const at = (r: number, c: number): number =>
        values[Math.min(Math.max(r, 0), height - 1) * width + Math.min(Math.max(c, 0), width - 1)]!;
    let centre = 0;
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) centre += MIDDLE_WEIGHTS[i]! * MIDDLE_WEIGHTS[j]! * at(row - 1 + i, col - 1 + j);
    }
    const nwSe = (at(row, col) + at(row + 1, col + 1)) / 2;
    const neSw = (at(row, col + 1) + at(row + 1, col)) / 2;
    return Math.abs(nwSe - centre) < Math.abs(neSw - centre);
}

/** Whether the mesh splits the cell (`col`, `row`) along its NW–SE diagonal (else NE–SW), as built in `indices`. */
export function cellSplitsNorthWestToSouthEast(model: TerrainModel, col: number, row: number): boolean {
    // the second index of the cell is c, its third d (NW–SE) or b (NE–SW)
    return model.indices[(row * (model.width - 1) + col) * 6 + 2] === (row + 1) * model.width + col + 1;
}

/**
 * Height (local y) of the rendered surface at local (x, z), interpolated within the mesh triangle containing it;
 * positions outside the grid are clamped to its edge.
 */
export function terrainHeightAt(model: TerrainModel, x: number, z: number): number {
    const { width, height, positions, bounds } = model;
    const colF = gridCoordinate(x, bounds.min.x, bounds.max.x, width);
    const rowF = gridCoordinate(z, bounds.min.z, bounds.max.z, height);
    const col0 = Math.min(Math.floor(colF), Math.max(width - 2, 0));
    const row0 = Math.min(Math.floor(rowF), Math.max(height - 2, 0));
    const col1 = Math.min(col0 + 1, width - 1);
    const row1 = Math.min(row0 + 1, height - 1);
    const tx = colF - col0;
    const tz = rowF - row0;
    const y = (row: number, col: number): number => positions[(row * width + col) * 3 + 1]!;
    const nw = y(row0, col0);
    const ne = y(row0, col1);
    const sw = y(row1, col0);
    const se = y(row1, col1);
    if (width >= 2 && height >= 2 && cellSplitsNorthWestToSouthEast(model, col0, row0)) {
        if (tx >= tz) return nw + tx * (ne - nw) + tz * (se - ne);
        return nw + tz * (sw - nw) + tx * (se - sw);
    }
    if (tx + tz <= 1) return nw + tx * (ne - nw) + tz * (sw - nw);
    return se + (1 - tx) * (sw - se) + (1 - tz) * (ne - se);
}

function gridCoordinate(value: number, min: number, max: number, size: number): number {
    if (size < 2 || max <= min) return 0;
    const t = Math.min(Math.max((value - min) / (max - min), 0), 1);
    return t * (size - 1);
}
