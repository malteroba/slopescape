import { LocalProjection } from '@/domain/geometry/local-projection';
import { type ElevationGrid, type GeoPoint, type Vec3, bboxCenter } from '@/domain/shared/geo';
import type { HypsometricPalette } from './hypsometric-palette';
import { type TerrainBase, baseYFor, buildTerrainBase } from './terrain-base';
import type { FineSamples, TerrainMesh, TerrainMeshInput } from './terrain-mesh';
import { type TriangleIndex, buildTriangleIndex, interpolateInMesh, locateInMesh } from './triangle-index';

/**
 * Renderer-agnostic terrain mesh made of plain typed arrays.
 * Vertices form a regular `width × height` grid, row-major from north-west to south-east,
 * so x is linear in the column and z is linear in the row. The per-vertex arrays always cover the whole grid (for
 * analyses such as slope colours); `indices` are the rendered triangles over these vertices.
 */
export interface TerrainModel {
    width: number;
    height: number;
    positions: Float32Array;
    /** Rendered triangles: two per grid cell (`surface: 'grid'`) or a simplified mesh (ADR-0023). */
    indices: Uint32Array;
    surface: 'grid' | 'simplified';
    /** Triangles of the simplified mesh by grid bucket, for height lookups; only for `surface: 'simplified'`. */
    triangleIndex?: TriangleIndex;
    /** Normals (true elevations) gentle ground is shaded with, see `calmNormals`; only for `surface: 'simplified'`. */
    calmNormals?: Int8Array;
    colors: Float32Array;
    /** Texture coordinates of the cell centres: a texture exactly covering the bbox lines up with the samples. */
    uvs: Float32Array;
    verticalExaggeration: number;
    /** How far the ground was lowered under water (ADR-0049) and dams, in true metres per grid sample; unset = nowhere. */
    channelDepths?: Float32Array;
    /** Geographic origin of the local frame (see `LocalProjection`). */
    origin: GeoPoint;
    /** Surface bounds; the base extends below `bounds.min.y`. */
    bounds: { min: Vec3; max: Vec3 };
    /** Side walls and bottom that turn the surface into a closed solid. */
    base: TerrainBase;
}

export function buildTerrainModel(
    grid: ElevationGrid,
    palette: HypsometricPalette,
    verticalExaggeration = 1,
    channelDepths?: Float32Array
): TerrainModel {
    const { width, height, bbox, values } = grid;
    const origin = bboxCenter(bbox);
    const projection = new LocalProjection(origin);
    const count = width * height;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    // x depends only on the column, z only on the row (equirectangular grid in the local frame)
    const xs = new Float64Array(width);
    for (let col = 0; col < width; col++) {
        const lon = bbox.minLon + ((col + 0.5) / width) * (bbox.maxLon - bbox.minLon);
        xs[col] = projection.toLocal({ lon, lat: origin.lat }, 0).x;
    }
    const zs = new Float64Array(height);
    for (let row = 0; row < height; row++) {
        const lat = bbox.maxLat - ((row + 0.5) / height) * (bbox.maxLat - bbox.minLat);
        zs[row] = projection.toLocal({ lon: origin.lon, lat }, 0).z;
    }
    let minY = Infinity;
    let maxY = -Infinity;

    // written straight into the typed arrays: no objects or arrays per sample (≈ 700 k samples per region)
    for (let row = 0; row < height; row++) {
        const z = zs[row]!;
        const v = 1 - (row + 0.5) / height;
        for (let col = 0; col < width; col++) {
            const i = row * width + col;
            const elevation = values[i]!;
            const y = elevation * verticalExaggeration;
            positions[i * 3] = xs[col]!;
            positions[i * 3 + 1] = y;
            positions[i * 3 + 2] = z;
            palette.writeColor(elevation, colors, i * 3);
            uvs[i * 2] = (col + 0.5) / width;
            uvs[i * 2 + 1] = v;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    const min = { x: Math.min(xs[0]!, xs[width - 1]!), y: minY, z: Math.min(zs[0]!, zs[height - 1]!) };
    const max = { x: Math.max(xs[0]!, xs[width - 1]!), y: maxY, z: Math.max(zs[0]!, zs[height - 1]!) };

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
    return {
        width,
        height,
        positions,
        indices,
        surface: 'grid',
        colors,
        uvs,
        verticalExaggeration,
        ...(channelDepths && { channelDepths }),
        origin,
        bounds: { min, max },
        base,
    };
}

/** Input of `buildTerrainMesh` for the grid of `model` (true elevations `elevations`) with the grid spacing in metres. */
export function terrainMeshInput(
    elevations: Float32Array,
    model: TerrainModel,
    maxErrorM: number,
    { fine, steepErrorM }: { fine?: FineSamples; steepErrorM?: number } = {}
): TerrainMeshInput {
    const { width, height, bounds } = model;
    return {
        elevations,
        width,
        height,
        maxErrorM,
        cellX: (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1),
        cellZ: (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1),
        ...(fine && { fine }),
        ...(steepErrorM !== undefined && { steepErrorM }),
    };
}

/**
 * The model rendered as the low-poly `mesh` (from `buildTerrainMesh` on its grid, ADR-0023): the mesh triangles
 * over the grid vertices, the base walls along the mesh's boundary vertices and a triangle index for
 * `terrainHeightAt`. Per-vertex arrays stay those of the grid.
 */
export function simplifyTerrainModel(model: TerrainModel, mesh: TerrainMesh): TerrainModel {
    const indices = mesh.indices.map((v) => mesh.samples[v]!);
    const used = new Uint8Array(model.width * model.height);
    for (const sample of mesh.samples) used[sample] = 1;
    const base = buildTerrainBase(model.width, model.height, model.positions, model.base.baseY, (i) => used[i] === 1);
    return {
        ...model,
        indices,
        surface: 'simplified',
        triangleIndex: buildTriangleIndex(indices, model.width, model.height),
        ...(mesh.calmNormals && { calmNormals: mesh.calmNormals }),
        base,
    };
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
    if (row >= 1 && col >= 1 && row + 2 < height && col + 2 < width) {
        // inside the grid no neighbour needs clamping
        let k = (row - 1) * width + col - 1;
        for (let i = 0; i < 4; i++, k += width) {
            const w = MIDDLE_WEIGHTS[i]!;
            centre +=
                w *
                (MIDDLE_WEIGHTS[0] * values[k]! +
                    MIDDLE_WEIGHTS[1] * values[k + 1]! +
                    MIDDLE_WEIGHTS[2] * values[k + 2]! +
                    MIDDLE_WEIGHTS[3] * values[k + 3]!);
        }
    } else {
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) centre += MIDDLE_WEIGHTS[i]! * MIDDLE_WEIGHTS[j]! * at(row - 1 + i, col - 1 + j);
        }
    }
    const nwSe = (at(row, col) + at(row + 1, col + 1)) / 2;
    const neSw = (at(row, col + 1) + at(row + 1, col)) / 2;
    return Math.abs(nwSe - centre) < Math.abs(neSw - centre);
}

/**
 * Whether the full grid splits the cell (`col`, `row`) along its NW–SE diagonal (else NE–SW), as built in `indices`;
 * only for `surface: 'grid'`.
 */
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
    if (model.triangleIndex) {
        const meshY = interpolateInMesh(model.triangleIndex, model.indices, positions, 3, 1, colF, rowF);
        if (!Number.isNaN(meshY)) return meshY;
    }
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

/** True elevation of a grid sample before the ground was lowered under water and dams. */
export function naturalElevation(model: TerrainModel, sample: number): number {
    return model.positions[sample * 3 + 1]! / model.verticalExaggeration + (model.channelDepths?.[sample] ?? 0);
}

/**
 * True elevation at local (x, z) as surveyed, without the channels of the water and with the dams, for what is measured on the terrain (gradients,
 * lengths): the channels are a look, not surveyed. It comes from the grid samples, as a low-poly surface only
 * approximates them.
 */
export function naturalElevationAt(model: TerrainModel, x: number, z: number): number {
    const { channelDepths, surface, width, height, bounds } = model;
    if (!channelDepths && surface === 'grid') return terrainHeightAt(model, x, z) / model.verticalExaggeration;
    const col = gridCoordinate(x, bounds.min.x, bounds.max.x, width);
    const row = gridCoordinate(z, bounds.min.z, bounds.max.z, height);
    const col0 = Math.floor(col);
    const row0 = Math.floor(row);
    const at = (r: number, c: number): number => naturalElevation(model, Math.min(r, height - 1) * width + Math.min(c, width - 1));
    const north = at(row0, col0) + (col - col0) * (at(row0, col0 + 1) - at(row0, col0));
    const south = at(row0 + 1, col0) + (col - col0) * (at(row0 + 1, col0 + 1) - at(row0 + 1, col0));
    return north + (row - row0) * (south - north);
}

/**
 * Where the attributes of the ground at local x/z are found: the triangle of the low-poly surface there, or the
 * nearest vertex of the full grid.
 */
export function terrainElementAt(model: TerrainModel, x: number, z: number): number {
    const { width, height, bounds, triangleIndex, indices } = model;
    const col = gridCoordinate(x, bounds.min.x, bounds.max.x, width);
    const row = gridCoordinate(z, bounds.min.z, bounds.max.z, height);
    if (triangleIndex) return Math.max(locateInMesh(triangleIndex, indices, width, col, row).triangle, 0);
    return Math.round(row) * width + Math.round(col);
}

function gridCoordinate(value: number, min: number, max: number, size: number): number {
    if (size < 2 || max <= min) return 0;
    const t = Math.min(Math.max((value - min) / (max - min), 0), 1);
    return t * (size - 1);
}

/** Draped lines are sampled several times per grid cell so they follow the surface. */
const SAMPLES_PER_CELL = 3;

/** Distance between points of lines draped on the surface: a fraction of a grid cell. */
export function sampleSpacing(model: TerrainModel): number {
    const { min, max } = model.bounds;
    const cellX = (max.x - min.x) / Math.max(model.width - 1, 1);
    const cellZ = (max.z - min.z) / Math.max(model.height - 1, 1);
    return Math.max(Math.min(cellX, cellZ), 1) / SAMPLES_PER_CELL;
}
