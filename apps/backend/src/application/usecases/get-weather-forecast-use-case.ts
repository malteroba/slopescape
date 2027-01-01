import type { Logger } from '@/application/ports/logger';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import { ExpiringCache } from '@/application/services/expiring-cache';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import type { SkiArea } from '@/domain/ski-area';
import { type WeatherForecast, forecastElevations, toForecastDays } from '@/domain/weather-forecast';

/** The models behind it are computed every few hours. */
const CACHE_LIFETIME_MS = 2 * 60 * 60 * 1000;

/** The forecast of new snow, clouds and air temperatures for a ski area (FR-WEATHER-001, ADR-0043). */
export class GetWeatherForecastUseCase {
    private readonly cache: ExpiringCache<WeatherForecast>;

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly source: WeatherForecastSource,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {
        this.cache = new ExpiringCache(CACHE_LIFETIME_MS, now);
    }

    /**
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     * @throws WeatherUnavailableError if the source fails.
     */
    async execute(id: string): Promise<WeatherForecast> {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        return this.cache.get(id, () => this.load(area));
    }

    private async load(area: SkiArea): Promise<WeatherForecast> {
        try {
            const points = await this.source.read(area.anchor, forecastElevations(area.statistics));
            return {
                elevationsM: points.map(({ elevationM }) => elevationM),
                days: toForecastDays(points),
                updatedAt: new Date(this.now()),
                provider: this.source.provider,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.log.warn(`The weather forecast is not available: ${message}`, { error: message });
            throw new WeatherUnavailableError('The weather forecast is not available.');
        }
    }
}
