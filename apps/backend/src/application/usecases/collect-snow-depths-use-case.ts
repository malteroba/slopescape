import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { GeoArea } from '@/domain/bounding-box';
import { isRecordable, latestCollectionTime, snowCollectionArea } from '@/domain/snow-depth';

/** Some networks have no archive, but one in trouble is left alone until its next time. */
const MAX_ATTEMPTS = 4;

export interface CollectSnowDepthsResult {
    /** Ids of the networks that were due. */
    readonly networks: readonly string[];
    /** Stations read. */
    readonly stations: number;
    /** Ids of the networks that did not answer. */
    readonly failed: readonly string[];
}

/** Stores the snow depths of all stations around the ski areas, whether somebody looks or not (ADR-0055). */
export class CollectSnowDepthsUseCase {
    /** Failed attempts since a collection became due, by network. */
    private readonly failures = new Map<string, { dueAt: number; count: number }>();

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly sources: readonly SnowDepthSource[],
        private readonly store: Pick<SnowDepthStore, 'save' | 'collectedAt'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Reads the networks not collected since their last collection time, so also what was missed while the server was down.
     *
     * @throws CatalogNotReadyError before the first import.
     */
    async execute(): Promise<CollectSnowDepthsResult> {
        const area = snowCollectionArea(this.index.current().entries.map((entry) => entry.area));
        const due = this.sources.filter((source) => this.isDue(source));
        const results = await Promise.all(due.map((source) => this.collect(source, area)));
        return {
            networks: due.map(({ id }) => id),
            stations: results.reduce<number>((sum, stations) => sum + (stations ?? 0), 0),
            failed: due.filter((_, i) => results[i] === undefined).map(({ id }) => id),
        };
    }

    private isDue(source: SnowDepthSource): boolean {
        const dueAt = this.dueAt(source);
        const collectedAt = this.store.collectedAt(source.id);
        if (collectedAt && collectedAt.getTime() >= dueAt) return false;
        const failure = this.failures.get(source.id);
        return failure?.dueAt !== dueAt || failure.count < MAX_ATTEMPTS;
    }

    private dueAt({ publishes }: SnowDepthSource): number {
        return latestCollectionTime(publishes, new Date(this.now())).getTime();
    }

    /** The number of stations read; `undefined` if that failed. */
    private async collect(source: SnowDepthSource, area: GeoArea): Promise<number | undefined> {
        const { id } = source;
        const dueAt = this.dueAt(source);
        const startedAt = new Date(this.now());
        try {
            const measurements = await source.readLatest(area);
            const now = new Date(this.now());
            this.store.save(
                id,
                measurements.filter((measurement) => isRecordable(measurement, now)),
                startedAt
            );
            this.failures.delete(id);
            this.log.debug(`Read ${measurements.length} snow depths of ${id}`, { source: id, stations: measurements.length });
            return measurements.length;
        } catch (reason) {
            const former = this.failures.get(id);
            this.failures.set(id, { dueAt, count: former?.dueAt === dueAt ? former.count + 1 : 1 });
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Snow depths of ${id} could not be collected: ${error}`, { source: id, error });
            return undefined;
        }
    }
}
