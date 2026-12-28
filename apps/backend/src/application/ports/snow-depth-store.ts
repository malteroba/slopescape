import type { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement } from '@/domain/snow-depth';

/** Keeps the measured snow depths, one value per station and day (ADR-0055). */
export interface SnowDepthStore {
    /**
     * Stores the measurements of a network. Of several on the same day the latest stays; saving one again changes nothing.
     *
     * @param network Id of the `SnowDepthSource`.
     */
    save(network: string, measurements: readonly SnowMeasurement[]): void;

    /** The latest measurement of every station of a network in the box, without stations whose latest one is from before `since`. */
    findLatest(network: string, box: BoundingBox, since: Date): SnowMeasurement[];
}
