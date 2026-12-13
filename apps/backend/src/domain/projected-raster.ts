import type { BoundingBox } from './bounding-box';
import { ElevationGrid } from './elevation-grid';
import { type GridSpec, samplePosition } from './grid-spec';
import type { Projection } from './projections/laea-europe';

/** A window of an elevation source in its own projected CRS, north up, square pixels. */
export interface ProjectedRaster {
    /** Outer north-west corner of the north-west pixel, metres in the CRS. */
    originX: number;
    originY: number;
    pixelSizeM: number;
    width: number;
    height: number;
    /** Row-major from the north-west. */
    values: Float32Array;
    /** Marks samples without data; NaN also counts as no data. */
    noData: number;
}

/** Axis-aligned extent in a projected CRS. */
export interface ProjectedExtent {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

const EDGE_STEPS = 16;

/**
 * Extent of `bbox` in `projection`. The edges of a geographic box are curved in most projections, so each edge
 * is sampled; extremes of a smooth projection lie on the boundary.
 */
export function projectedExtent(bbox: BoundingBox, projection: Projection): ProjectedExtent {
    const extent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let i = 0; i <= EDGE_STEPS; i++) {
        const t = i / EDGE_STEPS;
        const lon = bbox.minLon + t * bbox.widthDeg;
        const lat = bbox.minLat + t * bbox.heightDeg;
        for (const point of [
            { lon, lat: bbox.minLat },
            { lon, lat: bbox.maxLat },
            { lon: bbox.minLon, lat },
            { lon: bbox.maxLon, lat },
        ]) {
            const { x, y } = projection.forward(point);
            extent.minX = Math.min(extent.minX, x);
            extent.minY = Math.min(extent.minY, y);
            extent.maxX = Math.max(extent.maxX, x);
            extent.maxY = Math.max(extent.maxY, y);
        }
    }
    return extent;
}

/**
 * Samples `rasters` bilinearly at the geographic cell centres of `target` (projected with `projection`). Each
 * sample comes from the first raster whose extent contains it and whose neighbouring pixels all hold data; between
 * the outermost pixel centres and the raster edge the edge pixels are used. Returns `undefined` if any sample finds
 * no such raster: the rasters do not cover the region completely.
 */
export function resampleProjected(
    rasters: readonly ProjectedRaster[],
    projection: Projection,
    target: GridSpec
): ElevationGrid | undefined {
    const values = new Float32Array(target.width * target.height);
    for (let row = 0; row < target.height; row++) {
        for (let col = 0; col < target.width; col++) {
            const point = projection.forward(samplePosition(target, col, row));
            let value: number | undefined;
            for (const raster of rasters) {
                value = sampleRaster(raster, point.x, point.y);
                if (value !== undefined) break;
            }
            if (value === undefined) return undefined;
            values[row * target.width + col] = value;
        }
    }
    return new ElevationGrid(target, values, 'zero');
}

function sampleRaster(raster: ProjectedRaster, x: number, y: number): number | undefined {
    const { originX, originY, pixelSizeM, width, height, values, noData } = raster;
    // pixel coordinates relative to the pixel centres
    const px = (x - originX) / pixelSizeM - 0.5;
    const py = (originY - y) / pixelSizeM - 0.5;
    if (px < -0.5 || py < -0.5 || px > width - 0.5 || py > height - 0.5) return undefined;
    const cx = Math.min(Math.max(px, 0), width - 1);
    const cy = Math.min(Math.max(py, 0), height - 1);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(x0 + 1, width - 1);
    const y1 = Math.min(y0 + 1, height - 1);
    const corners = [values[y0 * width + x0]!, values[y0 * width + x1]!, values[y1 * width + x0]!, values[y1 * width + x1]!];
    if (corners.some((v) => v === noData || Number.isNaN(v))) return undefined;
    const tx = cx - x0;
    const ty = cy - y0;
    const top = corners[0]! * (1 - tx) + corners[1]! * tx;
    const bottom = corners[2]! * (1 - tx) + corners[3]! * tx;
    return top * (1 - ty) + bottom * ty;
}
