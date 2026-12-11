import type { BBox, GeoPoint } from './geo';
import { LocalProjection } from './local-projection';
import type { HexColor } from './rendering-style';

export const LAND_COVER_AREA_KINDS = ['forest', 'scrub', 'grassland', 'rock', 'scree', 'glacier', 'water'] as const;
export type LandCoverAreaKind = (typeof LAND_COVER_AREA_KINDS)[number];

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

export interface LandCoverStyle {
    /** Ground without mapped land cover, i.e. snow. */
    background: HexColor;
    colors: Record<LandCoverAreaKind, HexColor>;
    /** Drawn width of waterways in metres; they use the water colour. */
    waterwayWidths: Record<WaterwayKind, number>;
    /** Target resolution of the land-cover texture; coarser if the region exceeds the maximum texture size. */
    metresPerPixel: number;
}

/** Areas drawn later cover earlier ones, e.g. rock inside a forest polygon. */
const DRAW_ORDER: readonly LandCoverAreaKind[] = ['grassland', 'scrub', 'forest', 'scree', 'rock', 'glacier', 'water'];
const MIN_STROKE_PX = 1.5;

/** Shapes of a land-cover texture in pixel coordinates: x east from the west edge, y south from the north edge. */
export interface LandCoverDrawing {
    width: number;
    height: number;
    background: HexColor;
    /** In drawing order; each fill's rings are flat `[x0, y0, x1, y1, …]` and filled even-odd. */
    fills: { color: HexColor; rings: number[][] }[];
    strokes: { color: HexColor; width: number; points: number[] }[];
}

/**
 * Lays out the land-cover texture of a region. The image spans the box linearly in longitude and latitude, like
 * the terrain's texture coordinates and the backend's map textures.
 */
export function landCoverDrawing(landCover: LandCover, bbox: BBox, style: LandCoverStyle, maxSize: number): LandCoverDrawing {
    const projection = new LocalProjection({ lon: bbox.minLon, lat: (bbox.minLat + bbox.maxLat) / 2 });
    const widthM = projection.toLocal({ lon: bbox.maxLon, lat: projection.origin.lat }, 0).x;
    const heightM =
        projection.toLocal({ lon: bbox.minLon, lat: bbox.minLat }, 0).z - projection.toLocal({ lon: bbox.minLon, lat: bbox.maxLat }, 0).z;
    const metresPerPixel = Math.max(style.metresPerPixel, Math.max(widthM, heightM) / maxSize);
    const width = Math.max(1, Math.round(widthM / metresPerPixel));
    const height = Math.max(1, Math.round(heightM / metresPerPixel));
    const toPixels = (points: readonly GeoPoint[]): number[] =>
        points.flatMap(({ lon, lat }) => [
            ((lon - bbox.minLon) / (bbox.maxLon - bbox.minLon)) * width,
            ((bbox.maxLat - lat) / (bbox.maxLat - bbox.minLat)) * height,
        ]);

    const areas = landCover.features.flatMap((feature) => (feature.type === 'area' ? [feature] : []));
    const fills = DRAW_ORDER.flatMap((kind) =>
        areas.filter((area) => area.kind === kind).map((area) => ({ color: style.colors[kind], rings: area.rings.map(toPixels) }))
    );
    const strokes = WATERWAY_KINDS.flatMap((kind) =>
        landCover.features
            .filter((feature) => feature.type === 'line' && feature.kind === kind)
            .map((feature) => ({
                color: style.colors.water,
                width: Math.max(MIN_STROKE_PX, style.waterwayWidths[kind] / metresPerPixel),
                points: feature.type === 'line' ? toPixels(feature.line) : [],
            }))
    );
    return { width, height, background: style.background, fills, strokes };
}
