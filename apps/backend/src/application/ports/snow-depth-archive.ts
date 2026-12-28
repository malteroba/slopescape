import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

/** The past winters of a measuring network (ADR-0055). */
export interface SnowDepthArchive {
    /** Id of the `SnowDepthSource` whose stations it continues, or one of its own if the network has no current values. */
    readonly id: string;
    /**
     * One value per station and day since `from`, in parts that can be stored one by one. A station that the
     * `SnowDepthSource` knows too has the same `stationId`, name and place as there.
     */
    read(area: GeoArea, from: Date): AsyncIterable<SnowMeasurement[]>;
}
