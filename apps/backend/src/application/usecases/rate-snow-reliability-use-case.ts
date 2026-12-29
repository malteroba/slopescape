import type { Logger } from '@/application/ports/logger';
import type { SnowHistory } from '@/application/ports/snow-history';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { RatedStation, SnowRatings } from '@/application/services/snow-ratings';
import { startOfWinters } from '@/domain/snow-depth';
import { RATED_WINTERS, SNOW_DAY_CM, type SnowReliability, averageWinters, estimateSnowReliability } from '@/domain/snow-reliability';

/** Visitors are served after so many stations or ski areas, each of which takes about a millisecond at most. */
const BATCH_SIZE = 20;

/** Calculates the snow reliability of all ski areas from the stored winters (FR-SNOW-001, ADR-0054). */
export class RateSnowReliabilityUseCase {
    private ratedVersion: string | undefined;

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly history: Pick<SnowHistory, 'stations' | 'archiveVersion' | 'snowDaysByMonth'>,
        private readonly ratings: Pick<SnowRatings, 'replace'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Does nothing if neither the ski areas nor the past winters have changed since the last time.
     *
     * @throws CatalogNotReadyError before the first import of the ski areas.
     */
    async execute(): Promise<void> {
        const startedAt = this.now();
        const { entries, version: catalogVersion } = this.index.current();
        const from = startOfWinters(new Date(startedAt), RATED_WINTERS);
        const version = [catalogVersion, from.toISOString(), this.history.archiveVersion()].join();
        // a catalog of an earlier version does not know the height of the runs; the import after the start replaces it
        const isOutdated = !entries.some(({ area }) => area.runElevationM !== undefined);
        if (version === this.ratedVersion || isOutdated) return;

        const stations = await this.rateStations(from);
        const reliabilities = new Map<string, SnowReliability>();
        // without a height of the runs there are no downhill runs to rate
        let rateable = 0;
        for (const [i, { area }] of entries.entries()) {
            if (i % BATCH_SIZE === 0) await letOthersRun();
            if (area.runElevationM === undefined) continue;
            rateable++;
            const reliability = estimateSnowReliability(area.anchor, area.runElevationM, stations);
            if (reliability) reliabilities.set(area.id, reliability);
        }
        this.ratings.replace({ reliabilities, stations });
        this.ratedVersion = version;
        const data = { skiAreas: reliabilities.size, rateable, stations: stations.length, durationMs: this.now() - startedAt };
        const percent = Math.round((100 * data.skiAreas) / rateable);
        this.log.info(
            `Rated the snow reliability of ${data.skiAreas} of ${rateable} ski areas (${percent} %) from ${data.stations} stations in ${data.durationMs} ms`,
            data
        );
    }

    private async rateStations(from: Date): Promise<RatedStation[]> {
        const rated: RatedStation[] = [];
        for (const [i, station] of this.history.stations().entries()) {
            if (i % BATCH_SIZE === 0) await letOthersRun();
            const months = this.history.snowDaysByMonth(station.id, from.toISOString().slice(0, 10), SNOW_DAY_CM);
            const snowDaysByMonth = averageWinters(months, from.getUTCFullYear() + RATED_WINTERS);
            if (snowDaysByMonth) rated.push({ ...station, snowDaysByMonth });
        }
        return rated;
    }
}

const letOthersRun = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
