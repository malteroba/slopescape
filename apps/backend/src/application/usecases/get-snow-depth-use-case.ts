import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import { type NearbySnowMeasurement, oldestSnowMeasurement, selectSnowMeasurements, snowStationBox } from '@/domain/snow-depth';
import { startOfSeason } from '@/domain/snow-season';

/** The snow depth measured near a ski area (FR-WEATHER-002, ADR-0043): the newest stored values, no network is asked (ADR-0055). */
export class GetSnowDepthUseCase {
    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly networks: readonly Pick<SnowDepthSource, 'id' | 'coverage'>[],
        private readonly store: Pick<SnowDepthStore, 'findLatest' | 'collectedAt'>,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Empty if there is no suitable station.
     *
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     * @throws WeatherUnavailableError if nothing was found and a network could not be read lately, so that there may be a station.
     */
    execute(id: string): NearbySnowMeasurement[] {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        const now = new Date(this.now());
        const oldest = oldestSnowMeasurement(now);
        const box = snowStationBox(area);
        const networks = this.networks.filter(({ coverage }) => coverage.intersects(box)).map((network) => network.id);
        const candidates = networks.flatMap((network) => this.store.findLatest(network, box, oldest, startOfSeason(now)));
        const measurements = selectSnowMeasurements(area, candidates, now);
        if (measurements.length > 0) return measurements;
        const missing = networks.filter((network) => (this.store.collectedAt(network) ?? 0) < oldest);
        if (missing.length > 0) throw new WeatherUnavailableError(`Snow depths of ${missing.join(', ')} are not available.`);
        return [];
    }
}
