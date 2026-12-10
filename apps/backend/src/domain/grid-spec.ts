import type { BoundingBox, GeoPoint } from './bounding-box';
import type { RegionLimits } from './region-limits';

export interface GridSpec {
    bbox: BoundingBox;
    width: number;
    height: number;
}

const MIN_GRID_SIZE = 2;

/** Geo position of a sample at the cell centre; row 0 = north, col 0 = west. */
export function samplePosition(spec: GridSpec, col: number, row: number): GeoPoint {
    return {
        lon: spec.bbox.minLon + ((col + 0.5) / spec.width) * spec.bbox.widthDeg,
        lat: spec.bbox.maxLat - ((row + 0.5) / spec.height) * spec.bbox.heightDeg,
    };
}

/** Native resolution capped to `maxSize` (or `limits.maxGridSize`) on the longer axis, preserving aspect. */
export function computeTargetGridSpec(bbox: BoundingBox, nativeResolutionArcSec: number, limits: RegionLimits, maxSize?: number): GridSpec {
    const cap = Math.min(maxSize ?? limits.maxGridSize, limits.maxGridSize);
    const nativeWidth = Math.ceil((bbox.widthDeg * 3600) / nativeResolutionArcSec);
    const nativeHeight = Math.ceil((bbox.heightDeg * 3600) / nativeResolutionArcSec);
    const scale = Math.min(1, cap / Math.max(nativeWidth, nativeHeight));
    return {
        bbox,
        width: Math.max(MIN_GRID_SIZE, Math.round(nativeWidth * scale)),
        height: Math.max(MIN_GRID_SIZE, Math.round(nativeHeight * scale)),
    };
}
