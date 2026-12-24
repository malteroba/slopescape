import { GROUND_COVER_KINDS, type GroundCover } from './ground-cover';
import { type GroundRelief, groundRelief } from './ground-relief';
import type { LandCoverStyle, RockThreshold } from './land-cover';
import type { TerrainModel } from './terrain-model';
import { valueNoise } from './value-noise';

/** Pixels row by row from the north-west, RGBA 0–255. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export type GroundStyle = Pick<
    LandCoverStyle,
    'background' | 'valley' | 'groundRock' | 'groundRockDark' | 'groundRockWarm' | 'groundTurf' | 'ridgeBonusDegrees' | 'rockThresholds'
> & { colors: Pick<LandCoverStyle['colors'], 'grassland' | 'scree'> };

/** Degrees over which ground turns from snow through snow-dusted rock into bare rock, centred on the rock angle. */
const ROCK_BLEND_DEGREES = 9;
/** Exposure (`GroundRelief`) at which a ridge gets the whole `ridgeBonusDegrees`. */
const FULL_EXPOSURE = 0.2;
/** Slow variation of the rock angle, so that the snow line does not follow one slope angle everywhere. */
const PATCH_SIZE_M = 450;
const PATCH_DEGREES = 3;
/** Sun-facing slopes lose their snow this much earlier, shaded ones that much later. */
const ASPECT_DEGREES = 4;
/**
 * The steeper the whole mountain, the earlier its faces are rock and not grass: degrees of rock angle per degree of
 * `massifSlopes` from `MASSIF_FROM_DEGREES`, at most `MAX_MASSIF_DEGREES` either way. Fitted to orthophotos (ADR-0042).
 */
const MASSIF_WEIGHT = 0.75;
const MASSIF_FROM_DEGREES = 21;
const MAX_MASSIF_DEGREES = 15;
/** Slope from which snow slides off ground that is no rock, down to turf; the turf covers at most `TURF_SHARE`. */
const TURF_ABOVE_DEGREES = 46;
const TURF_BLEND_DEGREES = 16;
const TURF_SHARE = 0.45;
/** Mapped rock needs this much less slope to show; mapped scree and grassland are no rock faces and need more. */
const COVER_DEGREES = { rock: -16, scree: 3, grassland: 5 } as const;
/** Share of the scree colour on level scree, the rest is snow; it grows with the slope. */
const SCREE_SHARE = 0.1;
/** Rock strata: thickness of a layer, how far the layers bend, and their dip (metres per metre east and south). */
const LAYER_M = 45;
const LAYER_BEND_M = 60;
const LAYER_BEND_SIZE_M = 900;
const LAYER_DIP_X = 0.16;
const LAYER_DIP_Z = -0.09;
/** Extent of areas of the same kind of rock (grey or warm). */
const ROCK_KIND_SIZE_M = 1400;

type Channels = readonly [number, number, number];

/** The colours of the ground at one place at a time; `out` holds the result as sRGB channels 0–255. */
class GroundPainter {
    readonly out: [number, number, number] = [0, 0, 0];
    private readonly valley: Channels;
    private readonly snow: Channels;
    private readonly rock: Channels;
    private readonly rockDark: Channels;
    private readonly rockWarm: Channels;
    private readonly turf: Channels;
    private readonly grassland: Channels;
    private readonly scree: Channels;

    constructor(private readonly style: GroundStyle) {
        this.valley = channels(style.valley);
        this.snow = channels(style.background);
        this.rock = channels(style.groundRock);
        this.rockDark = channels(style.groundRockDark);
        this.rockWarm = channels(style.groundRockWarm);
        this.turf = channels(style.groundTurf);
        this.grassland = channels(style.colors.grassland);
        this.scree = channels(style.colors.scree);
    }

    /**
     * @param high position between the lowest (0) and the highest point (1) of the region
     * @param slope in degrees
     * @param exposure see `GroundRelief`
     * @param massifSlope see `GroundRelief`
     * @param southness 1 = faces south, -1 = faces north, 0 = east, west or level
     * @param cover value of `GroundCover`
     */
    paint(
        x: number,
        z: number,
        elevationM: number,
        high: number,
        slope: number,
        exposure: number,
        massifSlope: number,
        southness: number,
        cover: number
    ): void {
        const { style, out } = this;
        const kind = cover > 0 ? GROUND_COVER_KINDS[cover - 1] : undefined;
        const ridgeBonus = clamp(exposure / FULL_EXPOSURE, -1, 1) * style.ridgeBonusDegrees;
        const rockAngle =
            rockAngleAt(elevationM, style.rockThresholds) -
            clamp((massifSlope - MASSIF_FROM_DEGREES) * MASSIF_WEIGHT, -MAX_MASSIF_DEGREES, MAX_MASSIF_DEGREES) -
            ridgeBonus -
            southness * ASPECT_DEGREES +
            (kind ? COVER_DEGREES[kind] : 0);
        // the noise decides only near the rock angle
        const isNear = Math.abs(slope - rockAngle) < PATCH_DEGREES + ROCK_BLEND_DEGREES / 2;
        const patch = isNear ? valueNoise(x / PATCH_SIZE_M, z / PATCH_SIZE_M) * PATCH_DEGREES : 0;
        const bare = smoothstep((slope - rockAngle - patch) / ROCK_BLEND_DEGREES + 0.5);

        for (let c = 0; c < 3; c++) out[c] = mix(this.valley[c]!, this.snow[c]!, high);
        if (kind === 'grassland') this.blend(this.grassland, 1);
        if (kind === 'scree') this.blend(this.scree, Math.min(1, SCREE_SHARE + slope / 70));
        if (bare < 1) this.blend(this.turf, smoothstep((slope + ridgeBonus - TURF_ABOVE_DEGREES) / TURF_BLEND_DEGREES + 0.5) * TURF_SHARE);
        if (bare === 0) return;

        // sedimentary layers: bands along the elevation, tilted and bent, dark ones between light ones
        const bend = valueNoise(x / LAYER_BEND_SIZE_M, z / LAYER_BEND_SIZE_M) * LAYER_BEND_M;
        const layer = valueNoise((elevationM + x * LAYER_DIP_X + z * LAYER_DIP_Z + bend) / LAYER_M, 7);
        // steep walls are darker than broken, weathered rock and show the layers more clearly
        const wall = clamp((slope - 35) / 30, 0, 1);
        const dark = clamp(0.15 + 0.45 * wall + layer * (0.3 + 0.3 * wall), 0, 1);
        const warm = smoothstep(valueNoise(x / ROCK_KIND_SIZE_M + 31, z / ROCK_KIND_SIZE_M) + 0.35) * 0.55;
        for (let c = 0; c < 3; c++) {
            const light = mix(this.rock[c]!, this.rockWarm[c]!, warm);
            out[c] = mix(out[c]!, mix(light, this.rockDark[c]!, dark), bare);
        }
    }

    private blend(color: Channels, share: number): void {
        for (let c = 0; c < 3; c++) this.out[c] = mix(this.out[c]!, color[c]!, share);
    }
}

/**
 * The ground under the drawn land cover, one pixel per terrain sample (the samples are the pixel centres of an image
 * spanning the bbox): like `groundFacets`, for the full grid.
 */
export function groundImage(model: TerrainModel, style: GroundStyle, cover?: GroundCover): RgbaImage {
    const { width, height, positions, bounds, verticalExaggeration } = model;
    const { slopes, exposures, massifSlopes } = groundRelief(model);
    const painter = new GroundPainter(style);
    const reliefY = bounds.max.y - bounds.min.y;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        const y = positions[i * 3 + 1]!;
        // y is scaled by the exaggeration, so is the relief: the ratio does not depend on it
        const high = reliefY > 0 ? (y - bounds.min.y) / reliefY : 1;
        painter.paint(
            positions[i * 3]!,
            positions[i * 3 + 2]!,
            y / verticalExaggeration,
            high,
            slopes[i]!,
            exposures[i]!,
            massifSlopes[i]!,
            0,
            cover?.[i] ?? 0
        );
        for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(painter.out[c]!);
        data[i * 4 + 3] = 255;
    }
    return { width, height, data };
}

/** Weight of the slope of the facet itself against that of the face it lies in, which keeps faces in one piece. */
const OWN_SLOPE_WEIGHT = 0.4;

/**
 * The ground of a low-poly terrain (ADR-0023, ADR-0042) facet by facet, one colour per triangle of `model.indices`:
 * snow tinted by the elevation, rock where the ground is too steep for snow. The angle for that depends on the
 * elevation (`rockThresholds`) and the shape of the ground (`groundRelief`): steep massifs are rocky, gentle mountains
 * grassy; ridges and ribs are blown bare, gullies and bowls keep their snow. Mapped rock, scree and grassland (`cover`)
 * shift it as well instead of being drawn as flat areas. The slope is mostly that of the whole face, so single triangles
 * do not fall out of their surroundings.
 */
export function groundFacets(
    model: TerrainModel,
    style: GroundStyle,
    cover?: GroundCover,
    relief: GroundRelief = groundRelief(model)
): Uint32Array {
    const { positions, indices, bounds, verticalExaggeration, width } = model;
    const { slopes, exposures, massifSlopes } = relief;
    const painter = new GroundPainter(style);
    const reliefY = bounds.max.y - bounds.min.y;
    const colors = new Uint32Array(indices.length / 3);
    const normal: [number, number, number] = [0, 0, 0];
    for (let t = 0; t < colors.length; t++) {
        const a = indices[3 * t]!;
        const b = indices[3 * t + 1]!;
        const c = indices[3 * t + 2]!;
        // the sample at the centroid represents the inside of large facets, the corners lie on their edges
        const col = Math.round(((a % width) + (b % width) + (c % width)) / 3);
        const row = Math.round((Math.floor(a / width) + Math.floor(b / width) + Math.floor(c / width)) / 3);
        const centre = row * width + col;
        faceNormal(positions, a, b, c, verticalExaggeration, normal);
        const facetSlope = (Math.acos(Math.min(1, normal[1])) * 180) / Math.PI;
        const y = meanOf(positions, a * 3 + 1, b * 3 + 1, c * 3 + 1);
        painter.paint(
            meanOf(positions, a * 3, b * 3, c * 3),
            meanOf(positions, a * 3 + 2, b * 3 + 2, c * 3 + 2),
            y / verticalExaggeration,
            reliefY > 0 ? (y - bounds.min.y) / reliefY : 1,
            mix((slopes[centre]! + meanOf(slopes, a, b, c)) / 2, facetSlope, OWN_SLOPE_WEIGHT),
            (exposures[centre]! + meanOf(exposures, a, b, c)) / 2,
            massifSlopes[centre]!,
            normal[2],
            cover?.[centre] ?? 0
        );
        const { out } = painter;
        colors[t] = (Math.round(out[0]) << 16) | (Math.round(out[1]) << 8) | Math.round(out[2]);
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
 * The rock angle at `elevationM` (true elevation): interpolated linearly between the neighbouring entries of
 * `thresholds` (ascending by `fromM`), that of the first entry below it and of the last above it.
 */
export function rockAngleAt(elevationM: number, thresholds: readonly RockThreshold[]): number {
    let upper = 0;
    while (upper < thresholds.length && thresholds[upper]!.fromM <= elevationM) upper++;
    if (upper === 0) return thresholds[0]!.rockAboveDegrees;
    const low = thresholds[upper - 1]!;
    const high = thresholds[upper];
    if (!high) return low.rockAboveDegrees;
    return mix(low.rockAboveDegrees, high.rockAboveDegrees, (elevationM - low.fromM) / (high.fromM - low.fromM));
}

/** Writes the upward unit normal of triangle (a, b, c) at true elevations to `out`. */
function faceNormal(
    positions: Float32Array,
    a: number,
    b: number,
    c: number,
    verticalExaggeration: number,
    out: [number, number, number]
): void {
    const ux = positions[b * 3]! - positions[a * 3]!;
    const uy = (positions[b * 3 + 1]! - positions[a * 3 + 1]!) / verticalExaggeration;
    const uz = positions[b * 3 + 2]! - positions[a * 3 + 2]!;
    const vx = positions[c * 3]! - positions[a * 3]!;
    const vy = (positions[c * 3 + 1]! - positions[a * 3 + 1]!) / verticalExaggeration;
    const vz = positions[c * 3 + 2]! - positions[a * 3 + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) * (ny < 0 ? -1 : 1) || 1;
    out[0] = nx / length;
    out[1] = ny / length;
    out[2] = nz / length;
}

function channels(color: number): Channels {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

function meanOf(values: Float32Array, i: number, j: number, k: number): number {
    return (values[i]! + values[j]! + values[k]!) / 3;
}

function mix(from: number, to: number, t: number): number {
    return from + (to - from) * t;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

function smoothstep(t: number): number {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
}
