import { blur } from './blur';

/** Radius of the smoothing: the slope of the whole face counts, not the bumps on it. */
const FACE_RADIUS_M = 35;
/** Ground up to the first slope is gentle, from the second on it is steep, with a smooth change in between. */
const GENTLE_BELOW_DEGREES = 32;
const STEEP_ABOVE_DEGREES = 42;

/** An elevation grid, row-major from the north-west, with its spacing in metres. */
export interface FaceGrid {
    elevations: Float32Array;
    width: number;
    height: number;
    cellX: number;
    cellZ: number;
}

/** The slopes of the faces every sample of a grid lies in: metres of rise per metre eastwards and southwards. */
export interface SlopeFaces {
    east: Float32Array;
    south: Float32Array;
}

export function slopeFaces({ elevations, width, height, cellX, cellZ }: FaceGrid): SlopeFaces {
    const smooth = blur(elevations, width, height, Math.round(FACE_RADIUS_M / cellX), Math.round(FACE_RADIUS_M / cellZ));
    const east = new Float32Array(smooth.length);
    const south = new Float32Array(smooth.length);
    for (let row = 0; row < height; row++) {
        const above = Math.max(row - 1, 0);
        const below = Math.min(row + 1, height - 1);
        for (let col = 0; col < width; col++) {
            const left = Math.max(col - 1, 0);
            const right = Math.min(col + 1, width - 1);
            const i = row * width + col;
            if (right > left) east[i] = (smooth[row * width + right]! - smooth[row * width + left]!) / ((right - left) * cellX);
            if (below > above) south[i] = (smooth[below * width + col]! - smooth[above * width + col]!) / ((below - above) * cellZ);
        }
    }
    return { east, south };
}

/** How steep the face of a sample is: 0 = gentle (snow, meadows), 1 = steep (mostly rock). */
export function steepness({ east, south }: SlopeFaces, sample: number): number {
    const slope = (Math.atan(Math.hypot(east[sample]!, south[sample]!)) * 180) / Math.PI;
    const t = Math.min(Math.max((slope - GENTLE_BELOW_DEGREES) / (STEEP_ABOVE_DEGREES - GENTLE_BELOW_DEGREES), 0), 1);
    return t * t * (3 - 2 * t);
}

/**
 * The normals gentle ground is shaded with, one per triangle (three bytes, -127 to 127, at true elevations): that of the
 * face around the triangle instead of its own, so that snow slopes look calm. The steeper the face, the shorter the
 * normal, down to 0 on steep ground, whose facets keep their own normals; the length is the share of the calm normal.
 */
export function calmNormals(faces: SlopeFaces, samples: Uint32Array, indices: Uint32Array): Int8Array {
    const normals = new Int8Array(indices.length);
    for (let i = 0; i < indices.length; i += 3) {
        let east = 0;
        let south = 0;
        let steep = 0;
        for (let k = i; k < i + 3; k++) {
            const sample = samples[indices[k]!]!;
            east += faces.east[sample]! / 3;
            south += faces.south[sample]! / 3;
            steep += steepness(faces, sample) / 3;
        }
        const scale = (127 * (1 - steep)) / Math.sqrt(east * east + 1 + south * south);
        normals[i] = Math.round(-east * scale);
        normals[i + 1] = Math.round(scale);
        normals[i + 2] = Math.round(-south * scale);
    }
    return normals;
}
