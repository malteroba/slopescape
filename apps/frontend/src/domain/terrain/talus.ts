import { valueNoise } from '@/domain/shared/value-noise';
import type { TerrainModel } from './terrain-model';

/** Debris is followed downhill on cells of about this size; finer detail would be lost in the facets anyway. */
const CELL_M = 25;
/** Distance over which the debris thins out to 1/e on its way down from the rock. */
const REACH_M = 110;
/** Debris comes to rest between these slopes: it runs on over steeper ground and stays off flatter ground. */
const REST_BELOW_DEGREES = 14;
const RUN_ABOVE_DEGREES = 28;
/** Cells of rock above a place from which debris shows, and for the full cover. */
const FIRST_LOAD = 0.5;
const FULL_LOAD = 4;
/** Faces shed unevenly: parts of about this size shed much or nothing, so the debris lies in streaks and cones. */
const SOURCE_SIZE_M = 60;
/** The eight neighbours of a cell: columns and rows. */
const NEIGHBOURS = [-1, -1, 0, -1, 1, -1, -1, 0, 1, 0, -1, 1, 0, 1, 1, 1] as const;

/**
 * Debris below rock faces: how much of the ground at every place is covered by what falls off the rock above it
 * (0–1). It runs downhill, so it gathers where gullies leave a face and spreads into cones below.
 */
export interface Talus {
    /** Share at a terrain sample. */
    at(col: number, row: number): number;
}

/**
 * @param slopes per terrain sample in degrees, see `GroundRelief`
 * @param rockAt share of bare rock (0–1) at a terrain sample
 */
export function talus(model: TerrainModel, slopes: Float32Array, rockAt: (sample: number) => number): Talus {
    const { width, height, positions, bounds, verticalExaggeration } = model;
    const cellX = (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1);
    const cellZ = (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1);
    const strideX = Math.max(1, Math.round(CELL_M / (cellX || CELL_M)));
    const strideZ = Math.max(1, Math.round(CELL_M / (cellZ || CELL_M)));
    const cols = Math.ceil(width / strideX);
    const rows = Math.ceil(height / strideZ);
    const heights = new Float32Array(cols * rows);
    const sampleOf = (cell: number): number => Math.floor(cell / cols) * strideZ * width + (cell % cols) * strideX;
    for (let cell = 0; cell < heights.length; cell++) heights[cell] = positions[sampleOf(cell) * 3 + 1]! / verticalExaggeration;

    const distances = NEIGHBOURS.filter((_, k) => k % 2 === 0).map((_, n) =>
        Math.hypot(NEIGHBOURS[2 * n]! * strideX * cellX, NEIGHBOURS[2 * n + 1]! * strideZ * cellZ)
    );
    const incoming = new Float32Array(heights.length);
    const shares = new Float32Array(heights.length);
    const weights = new Float64Array(distances.length);
    for (const cell of fromTheTop(heights)) {
        const sample = sampleOf(cell);
        const x = positions[sample * 3]! / SOURCE_SIZE_M;
        const z = positions[sample * 3 + 2]! / SOURCE_SIZE_M;
        const rock = rockAt(sample);
        const load = incoming[cell]! + (rock > 0 ? rock * Math.max(0, 1 + 2 * valueNoise(x, z)) : 0);
        if (load < 0.01) continue;
        const run = clamp01((slopes[sample]! - REST_BELOW_DEGREES) / (RUN_ABOVE_DEGREES - REST_BELOW_DEGREES));
        shares[cell] = clamp01((load - FIRST_LOAD) / (FULL_LOAD - FIRST_LOAD)) * run;

        const col = cell % cols;
        const row = Math.floor(cell / cols);
        let total = 0;
        for (let n = 0; n < distances.length; n++) {
            const c = col + NEIGHBOURS[2 * n]!;
            const r = row + NEIGHBOURS[2 * n + 1]!;
            const isInside = c >= 0 && c < cols && r >= 0 && r < rows;
            const fall = isInside ? (heights[cell]! - heights[r * cols + c]!) / distances[n]! : 0;
            // most of it takes the steepest way, some spreads to the sides
            total += weights[n] = fall > 0 ? fall ** 4 : 0;
        }
        if (total === 0) continue;
        for (let n = 0; n < distances.length; n++) {
            if (weights[n] === 0) continue;
            const below = (row + NEIGHBOURS[2 * n + 1]!) * cols + col + NEIGHBOURS[2 * n]!;
            incoming[below]! += (load * run * Math.exp(-distances[n]! / REACH_M) * weights[n]!) / total;
        }
    }
    return {
        at: (col, row) => shares[Math.min(Math.round(row / strideZ), rows - 1) * cols + Math.min(Math.round(col / strideX), cols - 1)]!,
    };
}

/** Indices of `heights` from the highest to the lowest, sorted by whole metres (counting sort). */
function fromTheTop(heights: Float32Array): Uint32Array {
    let min = Infinity;
    let max = -Infinity;
    for (const h of heights) {
        min = Math.min(min, h);
        max = Math.max(max, h);
    }
    const starts = new Uint32Array(Math.floor(max - min) + 2);
    for (const h of heights) starts[Math.floor(max - h) + 1]!++;
    for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
    const order = new Uint32Array(heights.length);
    for (let i = 0; i < heights.length; i++) order[starts[Math.floor(max - heights[i]!)]!++] = i;
    return order;
}

function clamp01(value: number): number {
    return Math.min(Math.max(value, 0), 1);
}
