import type { BoundingBox, GeoArea } from '@/domain/bounding-box';
import type { PublishingInterval, SnowMeasurement } from '@/domain/snow-depth';

/** A network of stations measuring the snow depth (ADR-0043); the stations of all configured networks are used together. */
export interface SnowDepthSource {
    /** Stable id, also the value of `SNOW_DEPTH_SOURCES`. */
    readonly id: string;
    readonly attribution: string;
    /** How often there are new values, which decides how often it is asked. */
    readonly publishes: PublishingInterval;
    /** Where the network has stations; it is not asked for places elsewhere. */
    readonly coverage: BoundingBox;
    /** The latest measurement of every station in the area that reports one, however old or implausible. */
    readLatest(area: GeoArea): Promise<SnowMeasurement[]>;
}
