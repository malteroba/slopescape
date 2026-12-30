import type { LandCoverStyle, LandCoverSurfaceStyle, RockThreshold } from '@/domain/map-data/land-cover';
import type { Rgb } from '@/domain/shared/color';
import { valueNoise } from '@/domain/shared/value-noise';
import { type GroundRelief, groundRelief } from '@/domain/terrain/ground-relief';
import { type Talus, talus } from '@/domain/terrain/talus';
import { sunDirection } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { CLIFF_COVER, GROUND_COVER_KINDS, type GroundCover } from './ground-cover';

export type GroundStyle = Pick<
    LandCoverStyle,
    | 'background'
    | 'valley'
    | 'snowShade'
    | 'groundRock'
    | 'groundRockDark'
    | 'groundRockWarm'
    | 'groundTurf'
    | 'ridgeBonusDegrees'
    | 'rockThresholds'
> & { colors: Pick<LandCoverStyle['colors'], 'grassland' | 'scree'> };
/** `groundFacets` also shades the snow by the direction of the sun. */
export type SunlitGroundStyle = GroundStyle & Pick<LandCoverSurfaceStyle, 'sunAzimuthDegrees'>;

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
/** Ground along a cliff is rock from this slope on: the elevation data flattens cliffs. */
const CLIFF_ROCK_DEGREES = 26;
/** Share of the scree colour on level scree, the rest is snow; it grows with the slope. */
const SCREE_SHARE = 0.1;
/** Debris below rock (`talus`) is partly buried in snow: at most this much of it shows, halfway to the dark rock. */
const TALUS_SHARE = 0.65;
const TALUS_DARK = 0.5;
/** `snowShade` on slopes turned away from the sun, and in hollows, where the wind drops the snow. */
const SHADE_SHARE = 0.6;
const HOLLOW_SHARE = 0.2;
/** Exposure (`GroundRelief`) at which a hollow or an edge shows fully in the snow; less than for bare rock. */
const FULL_SNOW_EXPOSURE = 0.1;
/** Rock strata: thickness of a layer, how far the layers bend, and their dip (metres per metre east and south). */
const LAYER_M = 45;
const LAYER_BEND_M = 60;
const LAYER_BEND_SIZE_M = 900;
const LAYER_DIP_X = 0.16;
const LAYER_DIP_Z = -0.09;
/** Extent of areas of the same kind of rock (grey or warm). */
const ROCK_KIND_SIZE_M = 1400;

type Channels = readonly [number, number, number];

/** What the colour of one place depends on. One object is reused for all places. */
interface GroundSite {
    x: number;
    z: number;
    elevationM: number;
    /** Position between the lowest (0) and the highest point (1) of the region. */
    high: number;
    /** In degrees. */
    slope: number;
    /** See `GroundRelief`. */
    exposure: number;
    /** See `GroundRelief`. */
    massifSlope: number;
    /** 1 = faces south, -1 = faces north, 0 = east, west or level. */
    southness: number;
    /** 0 = in the sun, 1 = turned away from it. */
    shade: number;
    /** See `Talus`. */
    talus: number;
    /** Value of `GroundCover`. */
    cover: number;
}
const newSite = (): GroundSite => ({
    x: 0,
    z: 0,
    elevationM: 0,
    high: 0,
    slope: 0,
    exposure: 0,
    massifSlope: 0,
    southness: 0,
    shade: 0,
    talus: 0,
    cover: 0,
});

/** The colours of the ground at one place at a time; `out` holds the result as sRGB channels 0–255. */
class GroundPainter {
    readonly out: [number, number, number] = [0, 0, 0];
    private readonly valley: Channels;
    private readonly snow: Channels;
    private readonly snowShade: Channels;
    private readonly rock: Channels;
    private readonly rockDark: Channels;
    private readonly rockWarm: Channels;
    private readonly debris: Channels;
    private readonly turf: Channels;
    private readonly grassland: Channels;
    private readonly scree: Channels;

    constructor(private readonly style: GroundStyle) {
        this.valley = channels(style.valley);
        this.snow = channels(style.background);
        this.snowShade = channels(style.snowShade);
        this.rock = channels(style.groundRock);
        this.rockDark = channels(style.groundRockDark);
        this.rockWarm = channels(style.groundRockWarm);
        const debris = (c: 0 | 1 | 2): number => mix(this.rock[c], this.rockDark[c], TALUS_DARK);
        this.debris = [debris(0), debris(1), debris(2)];
        this.turf = channels(style.groundTurf);
        this.grassland = channels(style.colors.grassland);
        this.scree = channels(style.colors.scree);
    }

    /** Share of bare rock at `site` (0–1), before the slow variation of the rock angle. */
    rockShare(site: GroundSite): number {
        return smoothstep((site.slope - this.rockAngle(site)) / ROCK_BLEND_DEGREES + 0.5);
    }

    private rockAngle({ elevationM, exposure, massifSlope, southness, cover }: GroundSite): number {
        const { rockThresholds, ridgeBonusDegrees } = this.style;
        const kind = coverKind(cover);
        const angle =
            rockAngleAt(elevationM, rockThresholds) -
            clamp((massifSlope - MASSIF_FROM_DEGREES) * MASSIF_WEIGHT, -MAX_MASSIF_DEGREES, MAX_MASSIF_DEGREES) -
            clamp(exposure / FULL_EXPOSURE, -1, 1) * ridgeBonusDegrees -
            southness * ASPECT_DEGREES +
            (kind ? COVER_DEGREES[kind] : 0);
        return cover === CLIFF_COVER ? Math.min(angle, CLIFF_ROCK_DEGREES) : angle;
    }

    paint(site: GroundSite): void {
        const { style, out } = this;
        const { x, z, elevationM, high, slope, exposure } = site;
        const kind = coverKind(site.cover);
        const rockAngle = this.rockAngle(site);
        // the noise decides only near the rock angle
        const isNear = Math.abs(slope - rockAngle) < PATCH_DEGREES + ROCK_BLEND_DEGREES / 2;
        const patch = isNear ? valueNoise(x / PATCH_SIZE_M, z / PATCH_SIZE_M) * PATCH_DEGREES : 0;
        const bare = smoothstep((slope - rockAngle - patch) / ROCK_BLEND_DEGREES + 0.5);

        for (let c = 0; c < 3; c++) out[c] = mix(this.valley[c]!, this.snow[c]!, high);
        // edges are swept to clean snow as bright as at the top; hollows and slopes without sun are blue from the sky
        const relief = clamp(exposure / FULL_SNOW_EXPOSURE, -1, 1);
        if (relief > 0) this.blend(this.snow, relief);
        if (kind === 'grassland') this.blend(this.grassland, 1);
        this.blend(this.snowShade, Math.max(site.shade * SHADE_SHARE, -relief * HOLLOW_SHARE));
        if (kind === 'scree') this.blend(this.scree, Math.min(1, SCREE_SHARE + slope / 70));
        const ridgeBonus = clamp(exposure / FULL_EXPOSURE, -1, 1) * style.ridgeBonusDegrees;
        if (bare < 1) this.blend(this.turf, smoothstep((slope + ridgeBonus - TURF_ABOVE_DEGREES) / TURF_BLEND_DEGREES + 0.5) * TURF_SHARE);
        if (site.talus > 0) this.blend(this.debris, site.talus * TALUS_SHARE);
        if (bare === 0) return;

        this.paintRock(x, z, elevationM, slope, bare);
    }

    /** Lays rock over `out`, as much as `bare` (0–1). */
    paintRock(x: number, z: number, elevationM: number, slope: number, bare: number): void {
        const { out } = this;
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

/** Colour (sRGB 0–1) of bare rock at a place in the local frame, with the same layers and tints as the ground there. */
export function rockColors(style: GroundStyle): (x: number, z: number, elevationM: number, slope: number) => Rgb {
    const painter = new GroundPainter(style);
    return (x, z, elevationM, slope) => {
        painter.paintRock(x, z, elevationM, slope, 1);
        return [painter.out[0] / 255, painter.out[1] / 255, painter.out[2] / 255];
    };
}

/** The ground under the drawn land cover as sRGB channels 0–1 per terrain sample: like `groundFacets`, for the full grid. */
export function groundVertices(model: TerrainModel, style: GroundStyle, cover?: GroundCover): Float32Array {
    const { width, height, positions, bounds, verticalExaggeration } = model;
    const relief = groundRelief(model);
    const { slopes, exposures, massifSlopes } = relief;
    const painter = new GroundPainter(style);
    const debris = debrisBelowRock(model, relief, painter, cover);
    const site = newSite();
    const reliefY = bounds.max.y - bounds.min.y;
    const colors = new Float32Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
        const y = positions[i * 3 + 1]!;
        // y is scaled by the exaggeration, so is the relief: the ratio does not depend on it
        const high = reliefY > 0 ? (y - bounds.min.y) / reliefY : 1;
        site.x = positions[i * 3]!;
        site.z = positions[i * 3 + 2]!;
        site.elevationM = y / verticalExaggeration;
        site.high = high;
        site.slope = slopes[i]!;
        site.exposure = exposures[i]!;
        site.massifSlope = massifSlopes[i]!;
        site.talus = debris.at(i % width, Math.floor(i / width));
        site.cover = cover?.[i] ?? 0;
        painter.paint(site);
        for (let c = 0; c < 3; c++) colors[i * 3 + c] = painter.out[c]! / 255;
    }
    return colors;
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
    style: SunlitGroundStyle,
    cover?: GroundCover,
    relief: GroundRelief = groundRelief(model)
): Uint32Array {
    const { positions, indices, bounds, verticalExaggeration, width } = model;
    const { slopes, exposures, massifSlopes } = relief;
    const painter = new GroundPainter(style);
    const debris = debrisBelowRock(model, relief, painter, cover);
    const site = newSite();
    const reliefY = bounds.max.y - bounds.min.y;
    const colors = new Uint32Array(indices.length / 3);
    const normal: [number, number, number] = [0, 0, 0];
    const [sunX, sunY, sunZ] = sunDirection(style.sunAzimuthDegrees);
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
        site.x = meanOf(positions, a * 3, b * 3, c * 3);
        site.z = meanOf(positions, a * 3 + 2, b * 3 + 2, c * 3 + 2);
        site.elevationM = y / verticalExaggeration;
        site.high = reliefY > 0 ? (y - bounds.min.y) / reliefY : 1;
        site.slope = mix((slopes[centre]! + meanOf(slopes, a, b, c)) / 2, facetSlope, OWN_SLOPE_WEIGHT);
        site.exposure = (exposures[centre]! + meanOf(exposures, a, b, c)) / 2;
        site.massifSlope = massifSlopes[centre]!;
        site.southness = normal[2];
        const sun = normal[0] * sunX + normal[1] * sunY + normal[2] * sunZ;
        // level ground (sun = 0.5) has none, slopes the sun does not reach all of it
        site.shade = smoothstep((sunY - 0.05 - sun) / (sunY - 0.05));
        site.talus = debris.at(col, row);
        site.cover = cover?.[centre] ?? 0;
        painter.paint(site);
        const { out } = painter;
        colors[t] = (Math.round(out[0]) << 16) | (Math.round(out[1]) << 8) | Math.round(out[2]);
    }
    return colors;
}

function debrisBelowRock(model: TerrainModel, relief: GroundRelief, painter: GroundPainter, cover?: GroundCover): Talus {
    const site = newSite();
    return talus(model, relief.slopes, (i) => {
        site.elevationM = model.positions[i * 3 + 1]! / model.verticalExaggeration;
        site.slope = relief.slopes[i]!;
        site.exposure = relief.exposures[i]!;
        site.massifSlope = relief.massifSlopes[i]!;
        site.cover = cover?.[i] ?? 0;
        return painter.rockShare(site);
    });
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

function coverKind(cover: number): (typeof GROUND_COVER_KINDS)[number] | undefined {
    return cover > 0 ? GROUND_COVER_KINDS[cover - 1] : undefined;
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
