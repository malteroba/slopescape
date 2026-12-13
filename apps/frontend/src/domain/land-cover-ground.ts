import type { LandCoverStyle, RockThreshold } from './land-cover';
import { slopeDegrees } from './slope';
import type { TerrainModel } from './terrain-model';

/** Pixels row by row from the north-west, RGBA 0–255. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export type GroundStyle = Pick<LandCoverStyle, 'background' | 'valley' | 'groundRock' | 'rockThresholds'>;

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
 * highest, and rock (`groundRock`) from `rockAboveDegrees` slope on, where snow does not stay, and on sharp crests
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
    const rock = channels(style.groundRock);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        // y is scaled by the exaggeration, so is the relief: the ratio does not depend on it
        const high = reliefY > 0 ? (positions[i * 3 + 1]! - lowestY) / reliefY : 1;
        const { rockAboveDegrees, ridgeRockDegrees } = rockThresholdsAt(
            positions[i * 3 + 1]! / model.verticalExaggeration,
            style.rockThresholds
        );
        const steep = smoothstep((slopes[i]! - rockAboveDegrees) / ROCK_BLEND_DEGREES + 0.5);
        const crest = smoothstep((crests[i]! - ridgeRockDegrees) / ROCK_BLEND_DEGREES + 0.5);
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
 * The ground of a low-poly terrain (ADR-0023) facet by facet, so that colour edges are the mesh edges: like
 * `groundImage`, but decided per rendered triangle without blending: snow tinted by the triangle's mean elevation,
 * rock where the triangle itself is at least `rockAboveDegrees` steep or where two of its corners lie on a crest
 * of at least `ridgeRockDegrees` (the facets along a crest edge). One colour per triangle of `model.indices`.
 */
export function groundFacets(model: TerrainModel, style: GroundStyle): Uint32Array {
    const { positions, indices, bounds, verticalExaggeration } = model;
    // only the samples the triangles use (a few percent of the grid for the low-poly mesh)
    const crests = crestDegrees(model, indices);
    const lowestY = bounds.min.y;
    const reliefY = bounds.max.y - bounds.min.y;
    const valley = channels(style.valley);
    const snow = channels(style.background);
    const colors = new Uint32Array(indices.length / 3);
    for (let t = 0; t < colors.length; t++) {
        const a = indices[3 * t]!;
        const b = indices[3 * t + 1]!;
        const c = indices[3 * t + 2]!;
        const meanY = (positions[a * 3 + 1]! + positions[b * 3 + 1]! + positions[c * 3 + 1]!) / 3;
        const { rockAboveDegrees, ridgeRockDegrees } = rockThresholdsAt(meanY / verticalExaggeration, style.rockThresholds);
        const steepCos = Math.cos((rockAboveDegrees * Math.PI) / 180);
        if (
            middle(crests[a]!, crests[b]!, crests[c]!) >= ridgeRockDegrees ||
            faceCos(positions, a, b, c, verticalExaggeration) <= steepCos
        ) {
            colors[t] = style.groundRock;
            continue;
        }
        const high = reliefY > 0 ? (meanY - lowestY) / reliefY : 1;
        let color = 0;
        for (let k = 0; k < 3; k++) color = (color << 8) | Math.round(valley[k]! + (snow[k]! - valley[k]!) * high);
        colors[t] = color;
    }
    return colors;
}

/** Facet colours (`groundFacets`) as sRGB channels 0–1, three per triangle. */
export function facetChannels(colors: Uint32Array): Float32Array {
    const channels = new Float32Array(colors.length * 3);
    for (let t = 0; t < colors.length; t++) {
        const color = colors[t]!;
        channels[3 * t] = ((color >> 16) & 0xff) / 255;
        channels[3 * t + 1] = ((color >> 8) & 0xff) / 255;
        channels[3 * t + 2] = (color & 0xff) / 255;
    }
    return channels;
}

/**
 * The rock angles at `elevationM` (true elevation): interpolated linearly between the neighbouring entries of
 * `thresholds` (ascending by `fromM`), those of the first entry below it and of the last above it.
 */
export function rockThresholdsAt(elevationM: number, thresholds: readonly RockThreshold[]): Omit<RockThreshold, 'fromM'> {
    const upper = thresholds.findIndex(({ fromM }) => fromM > elevationM);
    const at = (entry: RockThreshold): Omit<RockThreshold, 'fromM'> => ({
        rockAboveDegrees: entry.rockAboveDegrees,
        ridgeRockDegrees: entry.ridgeRockDegrees,
    });
    if (upper === 0) return at(thresholds[0]!);
    if (upper < 0) return at(thresholds[thresholds.length - 1]!);
    const low = thresholds[upper - 1]!;
    const high = thresholds[upper]!;
    const t = (elevationM - low.fromM) / (high.fromM - low.fromM);
    return {
        rockAboveDegrees: low.rockAboveDegrees + (high.rockAboveDegrees - low.rockAboveDegrees) * t,
        ridgeRockDegrees: low.ridgeRockDegrees + (high.ridgeRockDegrees - low.ridgeRockDegrees) * t,
    };
}

/** The middle one of three values. */
function middle(a: number, b: number, c: number): number {
    return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

/** Cosine of the slope of triangle (a, b, c), i.e. the vertical part of its unit normal, at true elevations. */
function faceCos(positions: Float32Array, a: number, b: number, c: number, verticalExaggeration: number): number {
    const p = (v: number, k: number): number => positions[v * 3 + k]! / (k === 1 ? verticalExaggeration : 1);
    const ux = p(b, 0) - p(a, 0);
    const uy = p(b, 1) - p(a, 1);
    const uz = p(b, 2) - p(a, 2);
    const vx = p(c, 0) - p(a, 0);
    const vy = p(c, 1) - p(a, 1);
    const vz = p(c, 2) - p(a, 2);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    return Math.abs(ny) / Math.hypot(nx, ny, nz);
}

/**
 * How sharp a crest each sample is, in degrees: in the steepest of four profiles (east-west, north-south, both
 * diagonals) through the sample where the ground falls away to both sides, the sum of both fall angles to the
 * neighbouring samples; 0 where no profile falls to both sides. A crest whose flanks fall at 30° each gives 60°, as
 * the angle between the two flank faces, like the crease angle of the shading. True elevations, independent of the
 * vertical exaggeration. With `only` (sample indices), just those samples; the others stay 0.
 */
export function crestDegrees(model: TerrainModel, only?: Uint32Array): Float32Array {
    const { width, height, positions, verticalExaggeration, bounds } = model;
    const cellX = (bounds.max.x - bounds.min.x) / Math.max(width - 1, 1);
    const cellZ = (bounds.max.z - bounds.min.z) / Math.max(height - 1, 1);
    const distances = PROFILES.map(([dc, dr]) => Math.hypot(dc * cellX, dr * cellZ));
    const offsets = PROFILES.map(([dc, dr]) => dr * width + dc);
    const crests = new Float32Array(width * height);
    const crestAt = (i: number): void => {
        const row = Math.floor(i / width);
        const col = i - row * width;
        if (row < 1 || col < 1 || row >= height - 1 || col >= width - 1) return;
        const centre = positions[i * 3 + 1]! / verticalExaggeration;
        let sharpest = 0;
        for (let p = 0; p < PROFILES.length; p++) {
            const before = centre - positions[(i - offsets[p]!) * 3 + 1]! / verticalExaggeration;
            const after = centre - positions[(i + offsets[p]!) * 3 + 1]! / verticalExaggeration;
            if (before > 0 && after > 0) {
                const sum = Math.atan(before / distances[p]!) + Math.atan(after / distances[p]!);
                if (sum > sharpest) sharpest = sum;
            }
        }
        crests[i] = (sharpest * 180) / Math.PI;
    };
    if (only) {
        const done = new Uint8Array(width * height);
        for (const i of only) {
            if (done[i] === 1) continue;
            done[i] = 1;
            crestAt(i);
        }
    } else {
        for (let i = 0; i < width * height; i++) crestAt(i);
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
