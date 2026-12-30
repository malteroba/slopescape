import type { TerrainModel } from './terrain-model';

/** Low enough for ridges and slopes to cast visible shadows; at 45° less than 1 % of the ground lies in shadow. */
const SUN_ELEVATION_RAD = (30 * Math.PI) / 180;
/** Compass direction of the sun unless the rendering style says otherwise: south. */
const DEFAULT_SUN_AZIMUTH_DEGREES = 180;

/**
 * Direction towards the sun in the local frame (x east, y up, z south), a unit vector. The azimuth is its compass
 * direction: 0 = north, 90 = east, 180 = south, 270 = west.
 */
export function sunDirection(azimuthDegrees: number): [number, number, number] {
    const azimuth = (azimuthDegrees * Math.PI) / 180;
    const level = Math.cos(SUN_ELEVATION_RAD);
    return [Math.sin(azimuth) * level, Math.sin(SUN_ELEVATION_RAD), -Math.cos(azimuth) * level];
}

/**
 * Baked light of the terrain on a grid over its bounds (ADR-0040): per cell how much of the sun reaches the ground
 * (cast shadows of the relief) and how much of the sky it sees (ambient occlusion in valleys and gullies). The sun
 * does not move, so this is computed once per terrain, in the worker, and costs nothing per frame.
 */
export interface TerrainLight {
    /** Cells per side; cell (0, 0) lies at the north-west corner of the terrain bounds, the last one at the south-east. */
    width: number;
    height: number;
    /**
     * Two bytes per cell, row by row from the north. Sun: how far the ray towards it clears the relief, or runs below it,
     * from 0 (in the shadow by `SUN_MARGIN_CELLS` or more) to 255 (clear by as much); `SUN_EDGE` is the edge of the shadow.
     * As the margin changes steadily across that edge, it is found between the cells as well, and drawn sharp at any
     * zoom. Sky: visibility from 0 (none) to 255 (all).
     */
    values: Uint8Array;
}

export interface TerrainLightOptions {
    /** At most this many cells per side (default 512); the elevation grid is sampled more coarsely above. */
    maxSize?: number;
    /** Compass direction of the sun (`sunDirection`), default south. */
    sunAzimuthDegrees?: number;
}

/** Directions and distances (in cells, doubling) of the horizon search for the sky visibility. */
const DEFAULT_MAX_SIZE = 512;
const SKY_DIRECTIONS = 8;
const SKY_FIRST_STEP_CELLS = 1;
const SKY_STEPS = 7;
/** Largest clearance of the sun ray that is told apart, in cells: what it can change by from one cell to the next. */
const SUN_MARGIN_CELLS = 2;
/** The byte of a ray that just touches the relief. */
const SUN_EDGE = 127.5;

/** Bakes the sun and sky visibility of the terrain (see `TerrainLight`). Deterministic; pure. */
export function buildTerrainLight(model: TerrainModel, options: TerrainLightOptions = {}): TerrainLight {
    return buildTerrainLightStrip(model, WHOLE_LIGHT, options);
}

/** One of `count` strips of rows of the light, numbered from the north, so that several workers can share the work. */
export interface TerrainLightStrip {
    index: number;
    count: number;
}

const WHOLE_LIGHT: TerrainLightStrip = { index: 0, count: 1 };

/** The rows of `buildTerrainLight` in a strip; `height` is the number of these rows. `joinTerrainLight` puts them together. */
export function buildTerrainLightStrip(model: TerrainModel, strip: TerrainLightStrip, options: TerrainLightOptions = {}): TerrainLight {
    const heights = new HeightField(model);
    const maxSize = options.maxSize ?? DEFAULT_MAX_SIZE;
    const width = Math.max(2, Math.min(model.width, maxSize));
    const height = Math.max(2, Math.min(model.height, maxSize));
    const sun = sunDirection(options.sunAzimuthDegrees ?? DEFAULT_SUN_AZIMUTH_DEGREES);
    const { min, max } = model.bounds;
    const cellM = Math.max((max.x - min.x) / (width - 1), (max.z - min.z) / (height - 1));
    const firstRow = Math.floor((height * strip.index) / strip.count);
    const endRow = Math.floor((height * (strip.index + 1)) / strip.count);
    const values = new Uint8Array(width * (endRow - firstRow) * 2);
    for (let row = firstRow; row < endRow; row++) {
        const z = min.z + ((max.z - min.z) * row) / (height - 1);
        for (let col = 0; col < width; col++) {
            const x = min.x + ((max.x - min.x) * col) / (width - 1);
            const y = heights.at(x, z);
            const i = 2 * ((row - firstRow) * width + col);
            values[i] = Math.round(SUN_EDGE * (1 + sunMargin(heights, x, y, z, sun, cellM) / (SUN_MARGIN_CELLS * cellM)));
            values[i + 1] = Math.round(255 * skyVisibility(heights, x, y, z, cellM));
        }
    }
    return { width, height: endRow - firstRow, values };
}

/** The whole light from all its strips, in their order. */
export function joinTerrainLight(strips: readonly TerrainLight[]): TerrainLight {
    const width = strips[0]?.width ?? 0;
    const height = strips.reduce((sum, strip) => sum + strip.height, 0);
    const values = new Uint8Array(width * height * 2);
    let offset = 0;
    for (const strip of strips) {
        values.set(strip.values, offset);
        offset += strip.values.length;
    }
    return { width, height, values };
}

/** Sun and sky (0–1) at a point, interpolated between the cells; it lies in the sun from 0.5 on. */
export function terrainLightAt(light: TerrainLight, model: TerrainModel, x: number, z: number): [number, number] {
    const { min, max } = model.bounds;
    const colF = fraction(x, min.x, max.x) * (light.width - 1);
    const rowF = fraction(z, min.z, max.z) * (light.height - 1);
    const col0 = Math.min(Math.floor(colF), light.width - 2);
    const row0 = Math.min(Math.floor(rowF), light.height - 2);
    const tx = colF - col0;
    const tz = rowF - row0;
    const result: [number, number] = [0, 0];
    for (let channel = 0; channel < 2; channel++) {
        const v = (row: number, col: number): number => light.values[2 * (row * light.width + col) + channel]!;
        const north = v(row0, col0) + tx * (v(row0, col0 + 1) - v(row0, col0));
        const south = v(row0 + 1, col0) + tx * (v(row0 + 1, col0 + 1) - v(row0 + 1, col0));
        result[channel] = (north + tz * (south - north)) / 255;
    }
    return result;
}

/** Sky visibility (0–1) per triangle of the terrain surface, taken at its centre: one per facet keeps the low-poly look (ADR-0024). */
export function facetSky(light: TerrainLight, model: TerrainModel): Float32Array {
    const { positions, indices } = model;
    return Float32Array.from({ length: indices.length / 3 }, (_, t) => {
        const [a, b, c] = [3 * indices[3 * t]!, 3 * indices[3 * t + 1]!, 3 * indices[3 * t + 2]!];
        const x = (positions[a]! + positions[b]! + positions[c]!) / 3;
        const z = (positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3;
        return terrainLightAt(light, model, x, z)[1];
    });
}

/** Sky visibility (0–1) per vertex of the terrain grid. */
export function vertexSky(light: TerrainLight, model: TerrainModel): Float32Array {
    const { positions } = model;
    return Float32Array.from(
        { length: positions.length / 3 },
        (_, v) => terrainLightAt(light, model, positions[3 * v]!, positions[3 * v + 2]!)[1]
    );
}

/** Smallest height of the ray towards the sun above the relief, negative where it runs below it; at most ± `SUN_MARGIN_CELLS`. */
function sunMargin(heights: HeightField, x: number, y: number, z: number, sun: readonly number[], cellM: number): number {
    const [dx, dy, dz] = sun as [number, number, number];
    const maxM = SUN_MARGIN_CELLS * cellM;
    let margin = maxM;
    // from the next cell on: closer by, the ray of any lit ground is about to touch it, which would hide the edge
    for (let t = cellM; ; t += heights.spacingM) {
        const px = x + dx * t;
        const pz = z + dz * t;
        const py = y + dy * t;
        if (!heights.contains(px, pz) || py - heights.maxY >= margin) return margin;
        margin = Math.min(margin, py - heights.at(px, pz));
        if (margin <= -maxM) return -maxM;
    }
}

/** Share of the sky above the horizon around the point (sky view factor), from the highest horizon in 8 directions. */
function skyVisibility(heights: HeightField, x: number, y: number, z: number, cellM: number): number {
    let blocked = 0;
    for (let d = 0; d < SKY_DIRECTIONS; d++) {
        const angle = (2 * Math.PI * d) / SKY_DIRECTIONS;
        const cx = Math.cos(angle);
        const cz = Math.sin(angle);
        let maxSine = 0;
        for (let step = 0, r = SKY_FIRST_STEP_CELLS * cellM; step < SKY_STEPS; step++, r *= 2) {
            const px = x + cx * r;
            const pz = z + cz * r;
            if (!heights.contains(px, pz)) break;
            const rise = heights.at(px, pz) - y;
            if (rise > 0) maxSine = Math.max(maxSine, rise / Math.sqrt(rise * rise + r * r)); // much faster than Math.hypot
        }
        blocked += maxSine;
    }
    return 1 - blocked / SKY_DIRECTIONS;
}

/**
 * Bilinear heights of the terrain surface on the elevation grid: those of the rendered triangles, not of the samples
 * between them, so that the shadows start at the ridges one sees.
 */
class HeightField {
    readonly maxY: number;
    /** Of the samples, the smaller one of both directions. */
    readonly spacingM: number;
    /** Only the heights, closer together in memory than in the positions of the model. */
    private readonly heights: Float32Array;
    private readonly width: number;
    private readonly height: number;
    private readonly minX: number;
    private readonly minZ: number;
    private readonly spanX: number;
    private readonly spanZ: number;

    constructor(model: TerrainModel) {
        const {
            width,
            height,
            bounds: { min, max },
        } = model;
        this.width = width;
        this.height = height;
        this.heights = surfaceHeights(model);
        this.minX = min.x;
        this.minZ = min.z;
        this.spanX = max.x - min.x;
        this.spanZ = max.z - min.z;
        this.maxY = max.y;
        this.spacingM = Math.min(this.spanX / (width - 1), this.spanZ / (height - 1));
    }

    contains(x: number, z: number): boolean {
        const u = (x - this.minX) / this.spanX;
        const v = (z - this.minZ) / this.spanZ;
        return u >= 0 && u <= 1 && v >= 0 && v <= 1;
    }

    at(x: number, z: number): number {
        const { width, height, heights } = this;
        const colF = Math.min(Math.max((x - this.minX) / this.spanX, 0), 1) * (width - 1);
        const rowF = Math.min(Math.max((z - this.minZ) / this.spanZ, 0), 1) * (height - 1);
        const col0 = Math.min(Math.floor(colF), width - 2);
        const row0 = Math.min(Math.floor(rowF), height - 2);
        const tx = colF - col0;
        const tz = rowF - row0;
        const i = row0 * width + col0;
        const nw = heights[i]!;
        const ne = heights[i + 1]!;
        const sw = heights[i + width]!;
        const se = heights[i + width + 1]!;
        const north = nw + tx * (ne - nw);
        return north + tz * (sw + tx * (se - sw) - north);
    }
}

/** Height of the rendered surface at every sample of the elevation grid; the corners of its triangles are samples. */
function surfaceHeights({ width, height, positions, indices, surface }: TerrainModel): Float32Array {
    const heights = Float32Array.from({ length: width * height }, (_, i) => positions[3 * i + 1]!);
    if (surface === 'grid') return heights;
    for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
        const [colA, colB, colC] = [a % width, b % width, c % width];
        const [rowA, rowB, rowC] = [Math.floor(a / width), Math.floor(b / width), Math.floor(c / width)];
        const area = (colB - colA) * (rowC - rowA) - (colC - colA) * (rowB - rowA);
        if (area === 0) continue;
        const [yA, yB, yC] = [positions[3 * a + 1]!, positions[3 * b + 1]!, positions[3 * c + 1]!];
        for (let row = Math.min(rowA, rowB, rowC); row <= Math.max(rowA, rowB, rowC); row++) {
            for (let col = Math.min(colA, colB, colC); col <= Math.max(colA, colB, colC); col++) {
                const shareB = ((col - colA) * (rowC - rowA) - (colC - colA) * (row - rowA)) / area;
                const shareC = ((colB - colA) * (row - rowA) - (col - colA) * (rowB - rowA)) / area;
                if (shareB < 0 || shareC < 0 || shareB + shareC > 1) continue;
                heights[row * width + col] = yA + shareB * (yB - yA) + shareC * (yC - yA);
            }
        }
    }
    return heights;
}

function fraction(value: number, min: number, max: number): number {
    return max > min ? Math.min(Math.max((value - min) / (max - min), 0), 1) : 0;
}
