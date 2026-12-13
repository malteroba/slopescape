import type { LandCoverStyle } from './land-cover';
import { terrainGradients } from './terrain-gradients';
import type { TerrainModel } from './terrain-model';

/** Pixels row by row from the north-west, RGBA 0–255. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export type GroundStyle = Pick<
    LandCoverStyle,
    'background' | 'screeAboveM' | 'rockAboveDegrees' | 'ridgeRockAboveM' | 'minGroundPatchAreaM2'
> & {
    colors: Pick<LandCoverStyle['colors'], 'grassland' | 'scree' | 'rock'>;
};

/**
 * Width of the blends towards scree around `screeAboveM` and towards rock around `rockAboveDegrees`; narrow, for
 * crisp (just anti-aliased) borders like those of the mapped areas.
 */
const SCREE_BLEND_M = 20;
const ROCK_BLEND_DEGREES = 1.5;
/**
 * Ridges and peaks: the ground lies at least `RIDGE_M` above the mean of its surroundings at `RIDGE_RADIUS_M`.
 * Tuned on Obertauern: a smaller radius found every bump and gave speckles, a larger one blurred the ridges.
 */
const RIDGE_M = 14;
const RIDGE_RADIUS_M = 120;
const RIDGE_BLEND_M = 1;
/**
 * Sunny slopes lose their snow first: on a slope facing due south the rock angle is this much lower and the scree
 * line this much lower, on one facing due north as much higher; scaled down on gentle slopes.
 */
const SOUTH_ROCK_DEGREES = 5;
const SOUTH_SCREE_M = 150;
/** Slope angle from which the aspect counts fully. */
const FULL_ASPECT_DEGREES = 20;
/** At most this many ground pixels per DEM sample and axis. */
const MAX_GROUND_SCALE = 4;
/** Caps the work on the main thread (≈ 150 ms on a desktop for 1.5 M pixels); the canvas smooths the rest. */
const MAX_GROUND_PIXELS = 1_500_000;
/** Grey of the shading layer that leaves the colours unchanged (soft-light blending). */
const NEUTRAL_GREY = 128;
/**
 * Tint of the hill shading per channel (r, g, b): shadows on snow look blue (blue darkens least), sunny slopes
 * slightly warm (blue lightens least).
 */
const SHADOW_TINT = [1.15, 1, 0.55] as const;
const SUNLIGHT_TINT = [1, 0.9, 0.6] as const;
/** Unit vector towards the sun: from the north-west (-x, -z) at 45° elevation, like the light of the 3D scene. */
const SUN = { x: -0.5, y: Math.SQRT1_2, z: -0.5 };

/**
 * The ground where OSM maps no land cover, derived from the DEM: snow-covered meadow shading from the grassland
 * colour at the lowest point of the region to the snow white (`background`) at `screeAboveM`, scree above, and rock
 * from `rockAboveDegrees` slope on, where snow does not stay, and on ridges and peaks above `ridgeRockAboveM`, so
 * the rock forms connected ridge lines instead of isolated patches. Sunny (south-facing) slopes show rock and scree
 * earlier than shady ones. Scree and rock patches smaller than `minGroundPatchAreaM2` stay snow.
 *
 * Elevation and gradient are interpolated per pixel and classified afterwards, so the borders stay sharp instead of
 * blurring between the DEM samples; `scale` (≤ 4, and ≤ `MAX_GROUND_PIXELS` in all) ground pixels per sample and
 * axis, the samples being the pixel centres of an image spanning the bbox. Mapped areas are drawn on top.
 */
export function groundImage(model: TerrainModel, style: GroundStyle, scale = 1): RgbaImage {
    const { width: nx, height: nz, positions, verticalExaggeration, bounds } = model;
    const affordable = Math.floor(Math.sqrt(MAX_GROUND_PIXELS / (nx * nz)));
    const factor = Math.max(Math.min(Math.round(scale), MAX_GROUND_SCALE, affordable), 1);
    const width = nx * factor;
    const height = nz * factor;
    const gradients = terrainGradients(model);
    const elevations = new Float32Array(nx * nz);
    for (let i = 0; i < nx * nz; i++) elevations[i] = positions[i * 3 + 1]! / verticalExaggeration;
    const lowest = elevations.reduce((min, elevation) => Math.min(min, elevation), Infinity);
    const ridges = ridgeHeights(model, elevations);

    // classify every pixel: how far it is snow-free (scree, rock) and how high it lies within the meadow range
    const toSnow = new Float32Array(width * height);
    const toScree = new Float32Array(width * height);
    const toRock = new Float32Array(width * height);
    const meadowRangeM = style.screeAboveM - lowest;
    for (let py = 0; py < height; py++) {
        // pixel centre in sample coordinates, clamped to the outermost samples
        const v = Math.min(Math.max((py + 0.5) / factor - 0.5, 0), nz - 1);
        const row = Math.min(Math.floor(v), Math.max(nz - 2, 0));
        const fv = nz > 1 ? v - row : 0;
        for (let px = 0; px < width; px++) {
            const u = Math.min(Math.max((px + 0.5) / factor - 0.5, 0), nx - 1);
            const col = Math.min(Math.floor(u), Math.max(nx - 2, 0));
            const fu = nx > 1 ? u - col : 0;
            const sample = (values: Float32Array): number => {
                const i = row * nx + col;
                const right = nx > 1 ? 1 : 0;
                const down = nz > 1 ? nx : 0;
                const top = values[i]! + (values[i + right]! - values[i]!) * fu;
                const bottom = values[i + down]! + (values[i + down + right]! - values[i + down]!) * fu;
                return top + (bottom - top) * fv;
            };
            const gx = sample(gradients.x);
            const gz = sample(gradients.z);
            const steepness = Math.hypot(gx, gz);
            const degrees = (Math.atan(steepness) * 180) / Math.PI;
            // +1 facing due south (the ground rises northwards, i.e. towards -z), -1 facing due north
            const south = steepness > 0 ? (-gz / steepness) * Math.min(degrees / FULL_ASPECT_DEGREES, 1) : 0;
            const elevation = sample(elevations);
            const k = py * width + px;
            toSnow[k] = meadowRangeM > 0 ? Math.min(Math.max((elevation - lowest) / meadowRangeM, 0), 1) : 1;
            const screeLine = style.screeAboveM - SOUTH_SCREE_M * south;
            toScree[k] = smoothstep((elevation - screeLine) / SCREE_BLEND_M + 0.5);
            const rockAngle = style.rockAboveDegrees - SOUTH_ROCK_DEGREES * south;
            const steep = smoothstep((degrees - rockAngle) / ROCK_BLEND_DEGREES + 0.5);
            const high = smoothstep((elevation - style.ridgeRockAboveM) / SCREE_BLEND_M + 0.5);
            toRock[k] = Math.max(steep, high * smoothstep((sample(ridges) - RIDGE_M) / RIDGE_BLEND_M + 0.5));
        }
    }
    const pixelAreaM2 = ((bounds.max.x - bounds.min.x) / nx / factor) * ((bounds.max.z - bounds.min.z) / nz / factor);
    const minPixels = style.minGroundPatchAreaM2 / pixelAreaM2;
    removeSmallPatches(toRock, width, height, minPixels);
    removeSmallPatches(toScree, width, height, minPixels);

    const meadow = channels(style.colors.grassland);
    const snow = channels(style.background);
    const scree = channels(style.colors.scree);
    const rock = channels(style.colors.rock);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let k = 0; k < width * height; k++) {
        for (let c = 0; c < 3; c++) {
            const covered = meadow[c]! + (snow[c]! - meadow[c]!) * toSnow[k]!;
            const ground = covered + (scree[c]! - covered) * toScree[k]!;
            data[k * 4 + c] = Math.round(ground + (rock[c]! - ground) * toRock[k]!);
        }
        data[k * 4 + 3] = 255;
    }
    return { width, height, data };
}

/**
 * Hill shading as a layer for soft-light blending over the land-cover texture (one pixel per grid sample): neutral
 * grey on flat ground, lighter and slightly warm on slopes facing the sun, darker and bluish on slopes facing away.
 * `strength` 0–1 scales the effect; it adds to the lighting of the 3D scene and makes ridges and gullies readable.
 */
export function hillshadeImage(model: TerrainModel, strength: number): RgbaImage {
    const { width, height } = model;
    const gradients = terrainGradients(model);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        // the surface normal of y = h(x, z) is (-dh/dx, 1, -dh/dz)
        const gx = gradients.x[i]!;
        const gz = gradients.z[i]!;
        const light = Math.max(0, (-gx * SUN.x + SUN.y - gz * SUN.z) / Math.hypot(gx, 1, gz));
        const delta = (NEUTRAL_GREY - 1) * strength * (light / SUN.y - 1);
        const tint = delta < 0 ? SHADOW_TINT : SUNLIGHT_TINT;
        for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(NEUTRAL_GREY + delta * tint[c]!);
        data[i * 4 + 3] = 255;
    }
    return { width, height, data };
}

/**
 * Clears connected patches (4-neighbourhood, any value > 0, so with their blended border) of fewer than
 * `minPixels` pixels.
 */
function removeSmallPatches(values: Float32Array, width: number, height: number, minPixels: number): void {
    if (minPixels <= 1) return;
    const seen = new Uint8Array(values.length);
    const patch: number[] = [];
    const stack: number[] = [];
    for (let start = 0; start < values.length; start++) {
        if (seen[start] || values[start]! <= 0) continue;
        patch.length = 0;
        stack.push(start);
        seen[start] = 1;
        while (stack.length > 0) {
            const k = stack.pop()!;
            patch.push(k);
            const x = k % width;
            const neighbours = [x > 0 ? k - 1 : -1, x < width - 1 ? k + 1 : -1, k - width, k + width];
            for (const n of neighbours) {
                if (n < 0 || n >= values.length || seen[n] || values[n]! <= 0) continue;
                seen[n] = 1;
                stack.push(n);
            }
        }
        if (patch.length < minPixels) for (const k of patch) values[k] = 0;
    }
    void height;
}

/**
 * How far each sample lies above the mean of eight points around it at `RIDGE_RADIUS_M` (metres): clearly positive
 * on ridges and peaks, negative in gullies and hollows, about 0 on even slopes.
 */
function ridgeHeights(model: TerrainModel, elevations: Float32Array): Float32Array {
    const { width: nx, height: nz, bounds } = model;
    const cellX = (bounds.max.x - bounds.min.x) / Math.max(nx - 1, 1);
    const cellZ = (bounds.max.z - bounds.min.z) / Math.max(nz - 1, 1);
    const rx = Math.max(1, Math.round(RIDGE_RADIUS_M / cellX));
    const rz = Math.max(1, Math.round(RIDGE_RADIUS_M / cellZ));
    const dx = Math.max(1, Math.round(rx / Math.SQRT2));
    const dz = Math.max(1, Math.round(rz / Math.SQRT2));
    const offsets = [
        [rx, 0],
        [-rx, 0],
        [0, rz],
        [0, -rz],
        [dx, dz],
        [dx, -dz],
        [-dx, dz],
        [-dx, -dz],
    ] as const;
    const at = (col: number, row: number): number =>
        elevations[Math.min(Math.max(row, 0), nz - 1) * nx + Math.min(Math.max(col, 0), nx - 1)]!;
    const ridges = new Float32Array(nx * nz);
    for (let row = 0; row < nz; row++) {
        for (let col = 0; col < nx; col++) {
            let sum = 0;
            for (const [ox, oz] of offsets) sum += at(col + ox, row + oz);
            ridges[row * nx + col] = at(col, row) - sum / offsets.length;
        }
    }
    return ridges;
}

function channels(color: number): [number, number, number] {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}

function smoothstep(t: number): number {
    const x = Math.min(Math.max(t, 0), 1);
    return x * x * (3 - 2 * x);
}
