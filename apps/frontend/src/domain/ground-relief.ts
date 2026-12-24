import type { TerrainModel } from './terrain-model';

/** Radius of the smoothing the slope is measured on: whole faces count, not single samples. */
const FACE_RADIUS_M = 25;
/** Radius of the surroundings a sample is compared with to tell ribs and ridges from gullies and bowls. */
const EXPOSURE_RADIUS_M = 110;
/** Radius of the mountain a sample belongs to: rocky massifs are steep all over, grassy hills only in places. */
const MASSIF_RADIUS_M = 500;

/** The shape of the ground around every terrain sample, at true elevations; the basis of where rock shows. */
export interface GroundRelief {
    /** Slope in degrees of the face a sample lies in. */
    slopes: Float32Array;
    /** Height above (ridges, ribs) or below (gullies, bowls) the mean of the surroundings, per metre of radius. */
    exposures: Float32Array;
    /** Mean of `slopes` over the mountain around a sample, in degrees. */
    massifSlopes: Float32Array;
}

export function groundRelief(model: TerrainModel): GroundRelief {
    const { width, height, positions, verticalExaggeration, bounds } = model;
    const cellX = (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1);
    const cellZ = (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1);
    const elevations = new Float32Array(width * height);
    for (let i = 0; i < elevations.length; i++) elevations[i] = positions[i * 3 + 1]! / verticalExaggeration;
    const blurred = (values: Float32Array, radiusM: number): Float32Array =>
        blur(values, width, height, Math.round(radiusM / (cellX || 1)), Math.round(radiusM / (cellZ || 1)));

    const faces = blurred(elevations, FACE_RADIUS_M);
    const slopes = new Float32Array(elevations.length);
    for (let row = 0; row < height; row++) {
        const north = Math.max(row - 1, 0);
        const south = Math.min(row + 1, height - 1);
        for (let col = 0; col < width; col++) {
            const west = Math.max(col - 1, 0);
            const east = Math.min(col + 1, width - 1);
            const dx = east > west ? (faces[row * width + east]! - faces[row * width + west]!) / ((east - west) * cellX) : 0;
            const dz = south > north ? (faces[south * width + col]! - faces[north * width + col]!) / ((south - north) * cellZ) : 0;
            slopes[row * width + col] = (Math.atan(Math.sqrt(dx * dx + dz * dz)) * 180) / Math.PI;
        }
    }

    const exposures = blurred(elevations, EXPOSURE_RADIUS_M);
    for (let i = 0; i < exposures.length; i++) exposures[i] = (elevations[i]! - exposures[i]!) / EXPOSURE_RADIUS_M;
    return { slopes, exposures, massifSlopes: blurred(slopes, MASSIF_RADIUS_M) };
}

/** Two box blurs in each direction (close to a Gaussian), in a time that does not depend on the radius. */
function blur(values: Float32Array, width: number, height: number, radiusCols: number, radiusRows: number): Float32Array {
    // each of the two passes takes half of the variance, so together they reach about the radius
    const cols = Math.max(1, Math.round(radiusCols / Math.SQRT2));
    const rows = Math.max(1, Math.round(radiusRows / Math.SQRT2));
    const from = Float32Array.from(values);
    const to = new Float32Array(values.length);
    for (let pass = 0; pass < 2; pass++) {
        boxRows(from, to, width, height, cols);
        boxColumns(to, from, width, height, rows);
    }
    return from;
}

/** Means over up to `2 radius + 1` samples along each row; the window is cut at the edges. */
function boxRows(from: Float32Array, to: Float32Array, width: number, height: number, radius: number): void {
    for (let row = 0; row < height; row++) {
        const start = row * width;
        let sum = 0;
        let count = 0;
        for (let col = 0; col < Math.min(radius, width); col++, count++) sum += from[start + col]!;
        for (let col = 0; col < width; col++) {
            if (col + radius < width) {
                sum += from[start + col + radius]!;
                count++;
            }
            if (col - radius - 1 >= 0) {
                sum -= from[start + col - radius - 1]!;
                count--;
            }
            to[start + col] = sum / count;
        }
    }
}

/** Like `boxRows` along the columns, still walking the memory row by row. */
function boxColumns(from: Float32Array, to: Float32Array, width: number, height: number, radius: number): void {
    const sums = new Float64Array(width);
    let count = 0;
    const add = (row: number, sign: 1 | -1): void => {
        for (let col = 0; col < width; col++) sums[col]! += sign * from[row * width + col]!;
        count += sign;
    };
    for (let row = 0; row < Math.min(radius, height); row++) add(row, 1);
    for (let row = 0; row < height; row++) {
        if (row + radius < height) add(row + radius, 1);
        if (row - radius - 1 >= 0) add(row - radius - 1, -1);
        for (let col = 0; col < width; col++) to[row * width + col] = sums[col]! / count;
    }
}
