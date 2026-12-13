import type { LandCoverStyle } from './land-cover';
import { slopeDegrees } from './slope';
import type { TerrainModel } from './terrain-model';

/** Pixels row by row from the north-west, RGBA 0–255. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export type GroundStyle = Pick<LandCoverStyle, 'background' | 'valley' | 'rockAboveDegrees' | 'ridgeRockDegrees'> & {
    colors: Pick<LandCoverStyle['colors'], 'rock'>;
};

/** Width of the blend from snow to rock, centred on `rockAboveDegrees` and on `ridgeRockDegrees`. */
const ROCK_BLEND_DEGREES = 4;
/** Neighbour offsets (col, row) of the four profiles through a sample: east-west, north-south and both diagonals. */
const PROFILES = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
] as const;

/**
 * The ground under the mapped land cover, one pixel per terrain sample (the samples are the pixel centres of an
 * image spanning the bbox): snow shaded from `valley` at the lowest point of the region to `background` at the
 * highest, and rock (`colors.rock`) from `rockAboveDegrees` slope on, where snow does not stay, and on sharp crests
 * (`ridgeRockDegrees`, see `crestDegrees`), where wind blows it off. Gives relief to regions with little OSM land
 * cover.
 */
export function groundImage(model: TerrainModel, style: GroundStyle): RgbaImage {
    const { width, height, positions, bounds } = model;
    const slopes = slopeDegrees(model);
    const crests = crestDegrees(model);
    const lowestY = bounds.min.y;
    const reliefY = bounds.max.y - bounds.min.y;
    const valley = channels(style.valley);
    const snow = channels(style.background);
    const rock = channels(style.colors.rock);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        // y is scaled by the exaggeration, so is the relief: the ratio does not depend on it
        const high = reliefY > 0 ? (positions[i * 3 + 1]! - lowestY) / reliefY : 1;
        const steep = smoothstep((slopes[i]! - style.rockAboveDegrees) / ROCK_BLEND_DEGREES + 0.5);
        const crest = smoothstep((crests[i]! - style.ridgeRockDegrees) / ROCK_BLEND_DEGREES + 0.5);
        const toRock = Math.max(steep, crest);
        for (let c = 0; c < 3; c++) {
            const ground = valley[c]! + (snow[c]! - valley[c]!) * high;
            data[i * 4 + c] = Math.round(ground + (rock[c]! - ground) * toRock);
        }
        data[i * 4 + 3] = 255;
    }
    return { width, height, data };
}

/**
 * How sharp a crest each sample is, in degrees: in the steepest of four profiles (east-west, north-south, both
 * diagonals) through the sample where the ground falls away to both sides, the sum of both fall angles to the
 * neighbouring samples; 0 where no profile falls to both sides. A crest whose flanks fall at 30° each gives 60°, as
 * the angle between the two flank faces, like the crease angle of the shading. True elevations, independent of the
 * vertical exaggeration.
 */
export function crestDegrees(model: TerrainModel): Float32Array {
    const { width, height, positions, verticalExaggeration, bounds } = model;
    const cellX = (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1);
    const cellZ = (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1);
    const y = (col: number, row: number): number => positions[(row * width + col) * 3 + 1]! / verticalExaggeration;
    const fall = (rise: number, distance: number): number => (Math.atan(rise / distance) * 180) / Math.PI;
    const crests = new Float32Array(width * height);
    for (let row = 1; row < height - 1; row++) {
        for (let col = 1; col < width - 1; col++) {
            const centre = y(col, row);
            let sharpest = 0;
            for (const [dc, dr] of PROFILES) {
                const distance = Math.hypot(dc * cellX, dr * cellZ);
                const before = centre - y(col - dc, row - dr);
                const after = centre - y(col + dc, row + dr);
                if (before > 0 && after > 0) sharpest = Math.max(sharpest, fall(before, distance) + fall(after, distance));
            }
            crests[row * width + col] = sharpest;
        }
    }
    return crests;
}

function channels(color: number): [number, number, number] {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

function smoothstep(t: number): number {
    const x = Math.min(Math.max(t, 0), 1);
    return x * x * (3 - 2 * x);
}
