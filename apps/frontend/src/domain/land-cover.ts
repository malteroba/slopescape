import type { Point2 } from './feature-layers';
import type { ForestAisle } from './forest-aisles';
import type { BBox, GeoPoint } from './geo';
import { isGroundCoverKind } from './ground-cover';
import type { RgbaImage } from './land-cover-ground';
import { LocalProjection } from './local-projection';
import type { HexColor } from './rendering-style';

export const LAND_COVER_AREA_KINDS = ['forest', 'scrub', 'grassland', 'rock', 'scree', 'glacier', 'water'] as const;
export type LandCoverAreaKind = (typeof LAND_COVER_AREA_KINDS)[number];

/**
 * Area kinds with a colour of their own. Rock takes the rock colours of the ground (`groundRock` …), water is drawn by
 * the water layer (ADR-0025).
 */
export const LAND_COVER_COLOR_KINDS = ['forest', 'scrub', 'grassland', 'scree', 'glacier'] as const;
export type LandCoverColorKind = (typeof LAND_COVER_COLOR_KINDS)[number];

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

/**
 * Areas drawn later cover earlier ones, e.g. rock inside a forest polygon; forest aisles are drawn right after forests.
 * Bare ground (`GROUND_COVER_KINDS`) erases what lies below it, since it is part of the ground colours (`groundCover`).
 * Water is not part of the texture: lakes, rivers and streams are surfaces of the water layer (`buildWater`).
 */
const DRAW_ORDER = ['grassland', 'scrub', 'forest', 'scree', 'rock', 'glacier'] as const satisfies readonly LandCoverAreaKind[];
const MIN_STROKE_PX = 1.5;

/** A fill (rings flat `[x0, y0, x1, y1, …]`, even-odd) or a stroke with round caps and joins, in pixels. */
/** `'ground'` erases what the shapes painted before, so the ground below shows (e.g. forest aisles). */
export type LandCoverPaintColor = HexColor | 'ground';

export type LandCoverPaint =
    | { type: 'fill'; color: LandCoverPaintColor; rings: number[][] }
    | { type: 'stroke'; color: LandCoverPaintColor; width: number; points: number[]; closed: boolean };

/** `clip` paints its shapes only inside its rings (even-odd). */
export type LandCoverShape = LandCoverPaint | { type: 'clip'; rings: number[][]; shapes: LandCoverPaint[] };

/** Shapes of a land-cover texture in pixel coordinates: x east from the west edge, y south from the north edge. */
export interface LandCoverDrawing {
    width: number;
    height: number;
    /** Undefined: transparent where no shape is drawn (the ground lies below, as facet colours of the terrain). */
    background: HexColor | undefined;
    /** Unmapped ground below the shapes, stretched over the drawing (`groundImage`); else `background`. */
    ground?: RgbaImage;
    /** In drawing order. */
    shapes: LandCoverShape[];
}

/** The local frame forest aisles for `landCoverDrawing` are given in: origin at the west edge, mid latitude. */
export function landCoverProjection(bbox: BBox): LocalProjection {
    return new LocalProjection({ lon: bbox.minLon, lat: (bbox.minLat + bbox.maxLat) / 2 });
}

/**
 * Lays out the land-cover texture of a region. The image spans the box linearly in longitude and latitude, like
 * the terrain's texture coordinates and the backend's map textures. Forest aisles (in `landCoverProjection`) are
 * erased from the forests, so the ground shows there, matching the gaps in the forest canopy.
 */
export function landCoverDrawing(
    landCover: LandCover,
    bbox: BBox,
    style: LandCoverStyle,
    maxSize: number,
    aisles: readonly ForestAisle[] = []
): LandCoverDrawing {
    const projection = landCoverProjection(bbox);
    const north = projection.toLocal({ lon: bbox.minLon, lat: bbox.maxLat }, 0).z;
    const widthM = projection.toLocal({ lon: bbox.maxLon, lat: projection.origin.lat }, 0).x;
    const heightM = projection.toLocal({ lon: bbox.minLon, lat: bbox.minLat }, 0).z - north;
    const metresPerPixel = Math.max(style.metresPerPixel, Math.max(widthM, heightM) / maxSize);
    const width = Math.max(1, Math.round(widthM / metresPerPixel));
    const height = Math.max(1, Math.round(heightM / metresPerPixel));
    const toPixels = (points: readonly GeoPoint[]): number[] =>
        points.flatMap(({ lon, lat }) => [
            ((lon - bbox.minLon) / (bbox.maxLon - bbox.minLon)) * width,
            ((bbox.maxLat - lat) / (bbox.maxLat - bbox.minLat)) * height,
        ]);
    // the projection is linear in longitude and latitude, so local metres map to pixels linearly as well
    const localToPixels = (points: readonly Point2[]): number[] =>
        points.flatMap(({ x, z }) => [(x / widthM) * width, ((z - north) / heightM) * height]);
    const strokeWidth = (widthInM: number): number => Math.max(MIN_STROKE_PX, widthInM / metresPerPixel);

    const aislePaints: { paint: LandCoverPaint; box: PixelBox }[] = aisles.map((aisle) => {
        if (aisle.type === 'area') {
            const rings = aisle.rings.map(localToPixels);
            return { paint: { type: 'fill', color: 'ground', rings }, box: pixelBox(rings, 0) };
        }
        const points = localToPixels(aisle.line);
        const lineWidth = strokeWidth(2 * aisle.halfWidthM);
        return {
            paint: { type: 'stroke', color: 'ground', width: lineWidth, points, closed: aisle.closed },
            box: pixelBox([points], lineWidth / 2),
        };
    });

    const areas = landCover.features.flatMap((feature) => (feature.type === 'area' ? [feature] : []));
    const shapes: LandCoverShape[] = [];
    for (const kind of DRAW_ORDER) {
        const fills = areas.filter((area) => area.kind === kind).map((area) => area.rings.map(toPixels));
        // nothing lies below the first kind, so it need not erase anything
        if (kind === 'grassland') continue;
        const color = isGroundCoverKind(kind) ? 'ground' : style.colors[kind];
        shapes.push(...fills.map((rings): LandCoverShape => ({ type: 'fill', color, rings })));
        if (kind !== 'forest' || aislePaints.length === 0) continue;
        // clipped per forest, since overlapping forest polygons would cancel out in one even-odd clip path
        for (const rings of fills) {
            const box = pixelBox(rings, 0);
            const inside = aislePaints.filter((aisle) => overlaps(aisle.box, box)).map((aisle) => aisle.paint);
            if (inside.length > 0) shapes.push({ type: 'clip', rings, shapes: inside });
        }
    }
    return { width, height, background: style.background, shapes };
}

interface PixelBox {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

function pixelBox(rings: readonly number[][], margin: number): PixelBox {
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const ring of rings) {
        for (let i = 0; i + 1 < ring.length; i += 2) {
            box.minX = Math.min(box.minX, ring[i]! - margin);
            box.maxX = Math.max(box.maxX, ring[i]! + margin);
            box.minY = Math.min(box.minY, ring[i + 1]! - margin);
            box.maxY = Math.max(box.maxY, ring[i + 1]! + margin);
        }
    }
    return box;
}

const overlaps = (a: PixelBox, b: PixelBox): boolean => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
