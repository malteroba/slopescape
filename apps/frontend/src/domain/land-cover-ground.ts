import type { LandCoverStyle } from './land-cover';
import { slopeDegrees } from './slope';
import type { TerrainModel } from './terrain-model';

/** Pixels row by row from the north-west, RGBA 0–255. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export type GroundStyle = Pick<LandCoverStyle, 'background' | 'valley' | 'rockAboveDegrees'> & {
    colors: Pick<LandCoverStyle['colors'], 'rock'>;
};

/** Width of the blend from snow to rock, centred on `rockAboveDegrees`. */
const ROCK_BLEND_DEGREES = 4;

/**
 * The ground under the mapped land cover, one pixel per terrain sample (the samples are the pixel centres of an
 * image spanning the bbox): snow shaded from `valley` at the lowest point of the region to `background` at the
 * highest, and rock (`colors.rock`) from `rockAboveDegrees` slope on, where snow does not stay. Gives relief to
 * regions with little OSM land cover.
 */
export function groundImage(model: TerrainModel, style: GroundStyle): RgbaImage {
    const { width, height, positions, bounds } = model;
    const slopes = slopeDegrees(model);
    const lowestY = bounds.min.y;
    const reliefY = bounds.max.y - bounds.min.y;
    const valley = channels(style.valley);
    const snow = channels(style.background);
    const rock = channels(style.colors.rock);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        // y is scaled by the exaggeration, so is the relief: the ratio does not depend on it
        const high = reliefY > 0 ? (positions[i * 3 + 1]! - lowestY) / reliefY : 1;
        const toRock = smoothstep((slopes[i]! - style.rockAboveDegrees) / ROCK_BLEND_DEGREES + 0.5);
        for (let c = 0; c < 3; c++) {
            const ground = valley[c]! + (snow[c]! - valley[c]!) * high;
            data[i * 4 + c] = Math.round(ground + (rock[c]! - ground) * toRock);
        }
        data[i * 4 + 3] = 255;
    }
    return { width, height, data };
}

function channels(color: number): [number, number, number] {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

function smoothstep(t: number): number {
    const x = Math.min(Math.max(t, 0), 1);
    return x * x * (3 - 2 * x);
}
