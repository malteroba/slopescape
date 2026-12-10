export interface GeoPoint {
    lon: number;
    lat: number;
}

export interface BBox {
    minLon: number;
    minLat: number;
    maxLon: number;
    maxLat: number;
}

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

export const bboxCenter = (bbox: BBox): GeoPoint => ({ lon: (bbox.minLon + bbox.maxLon) / 2, lat: (bbox.minLat + bbox.maxLat) / 2 });

/** Elevation samples at cell centres, row-major, row 0 = north, col 0 = west, metres. */
export interface ElevationGrid {
    bbox: BBox;
    width: number;
    height: number;
    values: Float32Array;
    minElevation: number;
    maxElevation: number;
}

export interface Terrain {
    grid: ElevationGrid;
    source: string;
    attribution: string;
}
