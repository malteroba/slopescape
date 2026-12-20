/** `[lon, lat]` in WGS84 degrees. */
export type LonLatDto = [number, number];

export type SkiLineGeometryDto = { type: 'LineString'; coordinates: LonLatDto[] } | { type: 'MultiLineString'; coordinates: LonLatDto[][] };

export interface LiftPropertiesDto {
    kind: 'lift';
    name?: string;
    ref?: string;
    /** OpenSkiData lift type, e.g. `chair_lift`, `gondola`, `t-bar`. */
    liftType?: string;
    /** Runs through a tunnel, below the surface (OpenSkiData `tunnel`); only present when true. */
    tunnel?: true;
    /** Belongs to other ski areas only; only present when true. */
    neighbour?: true;
    /** Persons per hour. */
    capacity?: number;
    /** Persons per chair or cabin. */
    occupancy?: number;
    /** Ride time in seconds. */
    durationS?: number;
    heating?: boolean;
    bubble?: boolean;
    detachable?: boolean;
}

export interface RunPropertiesDto {
    kind: 'run';
    name?: string;
    ref?: string;
    /** OpenSkiData run uses, e.g. `downhill`, `nordic`, `sled`. */
    uses: string[];
    /** OpenSkiData difficulty, e.g. `easy`, `intermediate`, `advanced`. */
    difficulty?: string;
    /** Runs through a tunnel, below the surface (OpenSkiData `tunnel`); only present when true. */
    tunnel?: true;
    /** OSM `piste:grooming`, e.g. `classic`, `mogul`, `backcountry`. */
    grooming?: string;
    lit?: boolean;
    /** Belongs to other ski areas only; only present when true. */
    neighbour?: true;
    /** Mapped as an area; the geometry holds its outlines. */
    isArea: boolean;
}

export interface SkiFeatureDto<P> {
    type: 'Feature';
    geometry: SkiLineGeometryDto;
    properties: P;
}

export type LiftFeatureDto = SkiFeatureDto<LiftPropertiesDto>;
export type RunFeatureDto = SkiFeatureDto<RunPropertiesDto>;

/** Response of `GET /api/v1/ski-areas/{id}/features`: operating lifts and runs as GeoJSON. */
export interface SkiFeatureCollectionDto {
    type: 'FeatureCollection';
    features: (LiftFeatureDto | RunFeatureDto)[];
    attribution: string;
}
