import type { BoundingBox } from '@/domain/bounding-box';
import type { SnowMeasurement, StoredSnowMeasurement } from '@/domain/snow-depth';

/** Keeps the measured snow depths, one value per station and day (ADR-0055). */
export interface SnowDepthStore {
    /**
     * Stores the measurements of a network that was read completely. Of several on the same day the latest stays.
     *
     * @param network Id of the `SnowDepthSource`.
     * @param collectedAt When reading it began.
     */
    save(network: string, measurements: readonly SnowMeasurement[], collectedAt: Date): void;

    /** Stores measurements from elsewhere, e.g. from an archive, by the same rule. The network does not count as collected by it. */
    add(network: string, measurements: readonly SnowMeasurement[]): void;

    /** The day since which the archive of the network has been imported completely. */
    importedFrom(network: string): Date | undefined;

    markImported(network: string, from: Date): void;

    /** When the network was last read completely. */
    collectedAt(network: string): Date | undefined;

    /**
     * The latest measurement of every station of a network in the box, without stations whose latest one is from before `since`.
     *
     * @param seasonStart The first day of `seasonDays`, `2026-11-01`.
     */
    findLatest(network: string, box: BoundingBox, since: Date, seasonStart: string): StoredSnowMeasurement[];
}
