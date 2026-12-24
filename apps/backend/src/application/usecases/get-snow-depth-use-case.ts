import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import type { SkiArea } from '@/domain/ski-area';
import { type NearbySnowMeasurement, selectSnowMeasurements, snowStationBox } from '@/domain/snow-depth';

const CACHE_LIFETIME_MS = 30 * 60 * 1000;

/** The snow depth measured near a ski area (FR-WEATHER-002, ADR-0043). */
export class GetSnowDepthUseCase {
    private readonly cache: ExpiringCache<NearbySnowMeasurement[]>;

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly sources: readonly SnowDepthSource[],
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {
        this.cache = new ExpiringCache(CACHE_LIFETIME_MS, now);
    }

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
        return this.cache.get(id, () => this.load(area));
    }

    private async load(area: SkiArea): Promise<NearbySnowMeasurement[]> {
        const box = snowStationBox(area);
        const sources = this.sources.filter(({ coverage }) => coverage.intersects(box));
        const results = await Promise.allSettled(sources.map((source) => source.readLatest(box)));
        const failed = results.flatMap((result, i) =>
            result.status === 'rejected' ? [{ id: sources[i]!.id, reason: result.reason }] : []
        );
        for (const { id, reason } of failed) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Snow depths of ${id} are not available: ${error}`, { source: id, error });
        }
        const candidates = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
        const measurements = selectSnowMeasurements(area, candidates, new Date(this.now()));
        if (measurements.length === 0 && failed.length > 0) {
            throw new WeatherUnavailableError(`Snow depths of ${failed.map(({ id }) => id).join(', ')} are not available.`);
        }
        return measurements;
    }
}
