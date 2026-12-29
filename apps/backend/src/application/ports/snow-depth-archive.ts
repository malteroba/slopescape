import type { GeoArea } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

/** The past winters of a measuring network (ADR-0055). */
export interface SnowDepthArchive {
    /** Id of the `SnowDepthSource` whose stations it continues, or one of its own if the network has no current values. */
    readonly id: string;
    /** Nothing is added between two editions, so that the end of a winter is no reason to read it again. */
    readonly hasOnlyEditions?: boolean;
    /** Its stations are far apart, so those farther from the ski areas are needed too for enough of them (`snowCollectionArea`). */
    readonly isSparse?: boolean;
    /**
     * Names the edition of the checked values with a few small requests: another name means that there are new ones. Missing where the
     * network does not tell, e.g. because its files grow every day.
     */
    readEdition?(): Promise<string>;
    /**
     * One value per station and day since `from`, in parts that can be stored one by one. A station that the
     * `SnowDepthSource` knows too has the same `stationId`, name and place as there.
     */
    read(area: GeoArea, from: Date): AsyncIterable<SnowMeasurement[]>;
}
