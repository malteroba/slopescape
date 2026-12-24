import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';

/** Colours of the user interface; `system`: as the device asks for (`prefers-color-scheme`). */
export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

/** `auto`: by the device, see `qualityProfile`. */
export const GRAPHICS_QUALITIES = ['auto', 'low', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/** `system`: as the device asks for (`prefers-reduced-motion`). */
export const MOTION_PREFERENCES = ['system', 'reduced', 'full'] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];

/** What the user chooses once for a device (FR-SET-001), unlike the layers, which belong to the shown map. */
export interface Settings {
    appearance: Appearance;
    quality: GraphicsQuality;
    motion: MotionPreference;
    units: UnitSystem;
    /** Elevation scale factor (1 = true proportions). */
    verticalExaggeration: number;
    /** The panel with frame rate, triangles and memory on the map (FR-SET-007). */
    showStats: boolean;
}

/** The settings until the user changes them; the exaggeration is the one of the rendering style. */
export const defaultSettings = (verticalExaggeration = 1): Settings => ({
    appearance: 'system',
    quality: 'auto',
    motion: 'system',
    units: DEFAULT_UNITS,
    verticalExaggeration,
    showStats: false,
});

const EXAGGERATIONS = [1, 1.25, 1.5, 2];

/** The exaggerations to choose from, ascending, always with the one of the rendering style. */
export const exaggerationOptions = (styleExaggeration: number): number[] =>
    [...new Set([...EXAGGERATIONS, styleExaggeration])].sort((a, b) => a - b);

/** What a graphics quality means for loading and drawing. */
export interface QualityProfile {
    /** Samples along the longer side of the elevation grid. */
    maxGridSize: number;
    /** Longest side of the land-cover texture in pixels. */
    maxTextureSize: number;
    /** Longest side of aerial images and maps in pixels. */
    maxRemoteTextureSize: number;
    /** Rendered pixels per CSS pixel at rest, at most. */
    maxPixelRatio: number;
}

/**
 * The profile of a quality. `auto` is the high one on desktops; phones get a quarter of the vertices (ADR-0022) and of
 * the texture memory (2048² RGBA = 16 MB instead of 64 MB, NFR-PERF-006), but stay sharp. `low` renders fewer pixels
 * too. Aerial images resolve far more than 4096 px over a region (0.3 m in Austria), hence up to 8192 px
 * (≈ 1.6 m/px for Damüls, 256 MB RGBA at most).
 */
export function qualityProfile(quality: GraphicsQuality, isPhone: boolean): QualityProfile {
    if (quality === 'high' || (quality === 'auto' && !isPhone)) {
        return { maxGridSize: 1024, maxTextureSize: 4096, maxRemoteTextureSize: 8192, maxPixelRatio: 2 };
    }
    return { maxGridSize: 512, maxTextureSize: 2048, maxRemoteTextureSize: 2048, maxPixelRatio: quality === 'low' ? 1 : 2 };
}
