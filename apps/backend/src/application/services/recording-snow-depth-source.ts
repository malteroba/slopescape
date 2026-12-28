import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { BoundingBox, GeoArea } from '@/domain/bounding-box';
import { type SnowMeasurement, isRecordable } from '@/domain/snow-depth';

/** A network whose measurements are stored as they are read (ADR-0055), also those that arrive too late for a visitor. */
export class RecordingSnowDepthSource implements SnowDepthSource {
    readonly id: string;
    readonly attribution: string;
    readonly coverage: BoundingBox;

    constructor(
        private readonly source: SnowDepthSource,
        private readonly store: Pick<SnowDepthStore, 'save'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {
        this.id = source.id;
        this.attribution = source.attribution;
        this.coverage = source.coverage;
    }

    async readLatest(area: GeoArea): Promise<SnowMeasurement[]> {
        const measurements = await this.source.readLatest(area);
        this.record(measurements);
        return measurements;
    }

    /** The visitor gets the values even if they cannot be stored. */
    private record(measurements: readonly SnowMeasurement[]): void {
        const now = new Date(this.now());
        try {
            this.store.save(
                this.id,
                measurements.filter((measurement) => isRecordable(measurement, now))
            );
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.error(`Snow depths of ${this.id} could not be stored: ${error}`, { source: this.id, error });
        }
    }
}
