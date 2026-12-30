import type { HexColor } from '@/domain/shared/color';
import type { GeoPoint } from '@/domain/shared/geo';

export const LAND_COVER_AREA_KINDS = ['forest', 'scrub', 'grassland', 'rock', 'scree', 'glacier', 'water'] as const;
export type LandCoverAreaKind = (typeof LAND_COVER_AREA_KINDS)[number];

/**
 * Area kinds with a colour of their own. Rock takes the rock colours of the ground (`groundRock` …), water is drawn by
 * the water layer (ADR-0025).
 */
export const LAND_COVER_COLOR_KINDS = ['forest', 'scrub', 'grassland', 'scree', 'glacier'] as const;
export type LandCoverColorKind = (typeof LAND_COVER_COLOR_KINDS)[number];

/**
 * Area kinds drawn over the ground, each with its own share of the land-cover image. At most three, one per colour
 * channel; grassland, scree and rock are part of the ground (`groundCover`).
 */
export const LAND_COVER_DRAWN_KINDS = ['scrub', 'forest', 'glacier'] as const satisfies readonly LandCoverColorKind[];
export type LandCoverDrawnKind = (typeof LAND_COVER_DRAWN_KINDS)[number];

export const WATERWAY_KINDS = ['river', 'stream'] as const;
export type WaterwayKind = (typeof WATERWAY_KINDS)[number];

/** Land cover from OSM, clipped to the region (FR-FEAT-009); area rings are open and combined even-odd. */
export type LandCoverFeature =
    | { id: string; type: 'area'; kind: LandCoverAreaKind; rings: readonly (readonly GeoPoint[])[] }
    | { id: string; type: 'line'; kind: WaterwayKind; line: readonly GeoPoint[] };

export interface LandCover {
    features: LandCoverFeature[];
    attribution: string;
}

/** Rock angle of the ground from an elevation on. */
export interface RockThreshold {
    /** True elevation in metres. */
    fromM: number;
    /** Slope angle in degrees from which the ground shows rock, since snow does not stay. */
    rockAboveDegrees: number;
}

export interface LandCoverStyle {
    /** Ground without mapped land cover, i.e. snow; at the highest point of the region. */
    background: HexColor;
    /** Snow at the lowest point of the region; blends linearly into `background` with the elevation. */
    valley: HexColor;
    /** Snow turned away from the sun and in hollows. */
    snowShade: HexColor;
    /** Light grey rock of the ground, mapped or not; varies to `groundRockWarm` over the region … */
    groundRock: HexColor;
    /** … and to this in dark layers and steep walls. */
    groundRockDark: HexColor;
    /** Rock with a warm (ochre) tint. */
    groundRockWarm: HexColor;
    /** Dry alpine grass where snow slides off steep ground that is no rock. */
    groundTurf: HexColor;
    /** How many degrees earlier ridges and ribs show rock, and how many later gullies and bowls do. */
    ridgeBonusDegrees: number;
    /**
     * From which slope the ground shows rock, by elevation: ascending by `fromM`, interpolated linearly in between,
     * the first and last entry hold below and above (see `rockAngleAt`).
     */
    rockThresholds: readonly RockThreshold[];
    colors: Record<LandCoverColorKind, HexColor>;
    /** Target resolution of the land-cover texture; coarser if the region exceeds the maximum texture size. */
    metresPerPixel: number;
}

/** What the surface of the terrain is coloured by: the land cover, and the sun its snow is turned to or away from. */
export interface LandCoverSurfaceStyle extends LandCoverStyle {
    /** See `TerrainStyle.sunAzimuthDegrees`. */
    sunAzimuthDegrees: number;
}
