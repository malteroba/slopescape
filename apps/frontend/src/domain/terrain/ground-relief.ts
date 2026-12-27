import { blur } from './blur';
import { type TerrainModel, naturalElevation } from './terrain-model';

/** Radius of the smoothing the slope is measured on: whole faces count, not single samples. */
const FACE_RADIUS_M = 25;
/** Radius of the surroundings a sample is compared with to tell ribs and ridges from gullies and bowls. */
const EXPOSURE_RADIUS_M = 110;
/** Radius of the mountain a sample belongs to: rocky massifs are steep all over, grassy hills only in places. */
const MASSIF_RADIUS_M = 500;

/** The shape of the ground around every terrain sample, at true elevations without the channels of the water; the basis of where rock shows. */
export interface GroundRelief {
    /** Slope in degrees of the face a sample lies in. */
    slopes: Float32Array;
    /** Height above (ridges, ribs) or below (gullies, bowls) the mean of the surroundings, per metre of radius. */
    exposures: Float32Array;
    /** Mean of `slopes` over the mountain around a sample, in degrees. */
    massifSlopes: Float32Array;
}

export function groundRelief(model: TerrainModel): GroundRelief {
    const elevations = naturalElevations(model);
    const slopes = slopesOf(model, elevations);
    const exposures = blurred(model, elevations, EXPOSURE_RADIUS_M);
    for (let i = 0; i < exposures.length; i++) exposures[i] = (elevations[i]! - exposures[i]!) / EXPOSURE_RADIUS_M;
    return { slopes, exposures, massifSlopes: blurred(model, slopes, MASSIF_RADIUS_M) };
}

/** Only the `slopes` of `groundRelief`. */
export function reliefSlopes(model: TerrainModel): Float32Array {
    return slopesOf(model, naturalElevations(model));
}

function naturalElevations(model: TerrainModel): Float32Array {
    const elevations = new Float32Array(model.width * model.height);
    for (let i = 0; i < elevations.length; i++) elevations[i] = naturalElevation(model, i);
    return elevations;
}

function cellSizes({ width, height, bounds }: TerrainModel): { cellX: number; cellZ: number } {
    return {
        cellX: (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1),
        cellZ: (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1),
    };
}

function blurred(model: TerrainModel, values: Float32Array, radiusM: number): Float32Array {
    const { cellX, cellZ } = cellSizes(model);
    return blur(values, model.width, model.height, Math.round(radiusM / (cellX || 1)), Math.round(radiusM / (cellZ || 1)));
}

function slopesOf(model: TerrainModel, elevations: Float32Array): Float32Array {
    const { width, height } = model;
    const { cellX, cellZ } = cellSizes(model);
    const faces = blurred(model, elevations, FACE_RADIUS_M);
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
    return slopes;
}
