import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { BoundingBox } from '@/domain/bounding-box';
import { SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import {
    type NearbySnowMeasurement,
    type SnowMeasurement,
    oldestSnowMeasurement,
    selectSnowMeasurements,
    snowStationBox,
} from '@/domain/snow-depth';

/** Somebody is waiting: a network that is slower counts as failed. Its answer arrives in its cache for the next visitor. */
const DEADLINE_MS = 6_000;

/**
 * The snow depth measured near a ski area (FR-WEATHER-002, ADR-0043). The sources keep what they have loaded; for a network
 * that fails, the stored values stand in (ADR-0055).
 */
export class GetSnowDepthUseCase {
    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly sources: readonly SnowDepthSource[],
        private readonly store: Pick<SnowDepthStore, 'findLatest'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now,
        private readonly deadlineMs = DEADLINE_MS
    ) {}

    /**
     * Empty if there is no suitable station.
     *
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     * @throws WeatherUnavailableError if nothing was found and a source failed, so that there may be a station.
     */
    async execute(id: string): Promise<NearbySnowMeasurement[]> {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        const now = new Date(this.now());
        const box = snowStationBox(area);
        const sources = this.sources.filter(({ coverage }) => coverage.intersects(box));
        const results = await Promise.allSettled(sources.map((source) => withDeadline(source.readLatest(box), this.deadlineMs)));
        const failed = results.flatMap((result, i) =>
            result.status === 'rejected' ? [{ id: sources[i]!.id, reason: result.reason as unknown }] : []
        );
        for (const { id, reason } of failed) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Snow depths of ${id} are not available: ${error}`, { source: id, error });
        }
        const candidates = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
        const stored = failed.flatMap(({ id }) => this.findStored(id, box, now));
        const measurements = selectSnowMeasurements(area, [...candidates, ...stored], now);
        if (measurements.length === 0 && failed.length > 0) {
            throw new WeatherUnavailableError(`Snow depths of ${failed.map(({ id }) => id).join(', ')} are not available.`);
        }
        return measurements;
    }

    private findStored(network: string, box: BoundingBox, now: Date): SnowMeasurement[] {
        try {
            return this.store.findLatest(network, box, oldestSnowMeasurement(now));
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.error(`Stored snow depths of ${network} could not be read: ${error}`, { source: network, error });
            return [];
        }
    }
}

async function withDeadline<T>(task: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
    });
    try {
        return await Promise.race([task, deadline]);
    } finally {
        clearTimeout(timer);
    }
}
