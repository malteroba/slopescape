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

/**
 * Sample spacing of an elevation source: angular for geographic rasters (GLO-30: 1″ on both axes, so the
 * east-west spacing in metres shrinks with the latitude), metric for projected ones (national models: 1 m).
 */
export type NativeResolution = { arcSec: number } | { metres: number };

/** Metres per degree of latitude on the mean earth sphere. */
const METRES_PER_DEGREE = (6_371_008.8 * Math.PI) / 180;

/** Native resolution capped to `maxSize` (or `limits.maxGridSize`) on the longer axis, preserving aspect. */
export function computeTargetGridSpec(bbox: BoundingBox, resolution: NativeResolution, limits: RegionLimits, maxSize?: number): GridSpec {
    const cap = Math.min(maxSize ?? limits.maxGridSize, limits.maxGridSize);
    const [nativeWidth, nativeHeight] = nativeSize(bbox, resolution);
    const scale = Math.min(1, cap / Math.max(nativeWidth, nativeHeight));
    return {
        bbox,
        width: Math.max(MIN_GRID_SIZE, Math.round(nativeWidth * scale)),
        height: Math.max(MIN_GRID_SIZE, Math.round(nativeHeight * scale)),
    };
}

/** Distance in metres between neighbouring samples, on the axis where they are closer. */
export function sampleSpacing({ bbox, width, height }: GridSpec): number {
    const cosLat = Math.cos((bbox.center().lat * Math.PI) / 180);
    return Math.min((bbox.widthDeg * METRES_PER_DEGREE * cosLat) / width, (bbox.heightDeg * METRES_PER_DEGREE) / height);
}

/** The same region with samples at least `spacingM` apart, for data coarser than `spec`; unchanged if they already are. */
export function coarsenGridSpec(spec: GridSpec, spacingM: number): GridSpec {
    const scale = Math.min(1, sampleSpacing(spec) / spacingM);
    return {
        bbox: spec.bbox,
        width: Math.max(MIN_GRID_SIZE, Math.round(spec.width * scale)),
        height: Math.max(MIN_GRID_SIZE, Math.round(spec.height * scale)),
    };
}

/** Samples per axis at the native resolution; metric spacing is converted at the bbox's mid latitude. */
function nativeSize(bbox: BoundingBox, resolution: NativeResolution): [number, number] {
    if ('arcSec' in resolution) {
        return [Math.ceil((bbox.widthDeg * 3600) / resolution.arcSec), Math.ceil((bbox.heightDeg * 3600) / resolution.arcSec)];
    }
    const cosLat = Math.cos((bbox.center().lat * Math.PI) / 180);
    return [
        Math.ceil((bbox.widthDeg * METRES_PER_DEGREE * cosLat) / resolution.metres),
        Math.ceil((bbox.heightDeg * METRES_PER_DEGREE) / resolution.metres),
    ];
}
