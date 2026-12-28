import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import type { SkiArea } from '@/domain/ski-area';
import { type SnowDepths, mountainAndValley, oldestSnowMeasurement, selectSnowMeasurements, snowStationBox } from '@/domain/snow-depth';
import { startOfSeason } from '@/domain/snow-season';

const WORLD = BoundingBox.create(-180, -90, 180, 90);
/** New values come every three hours; going through all ski areas takes too long for every visitor. */
const LIFETIME_MS = 5 * 60 * 1000;

/** The current snow depth of all listed ski areas (FR-SEARCH-015), from the same stations as on their cards. */
export class ListSnowDepthsUseCase {
    private last: { version: string | undefined; expiresAt: number; depths: ReadonlyMap<string, SnowDepths> } | undefined;

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'version'>,
        private readonly listSkiAreas: Pick<ListSkiAreasUseCase, 'execute'>,
        private readonly networks: readonly Pick<SnowDepthSource, 'id' | 'coverage'>[],
        private readonly store: Pick<SnowDepthStore, 'findLatest'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * By ID of the ski area the snow depth on its mountain and in its valley; ski areas without a suitable station are left out.
     *
     * @throws CatalogNotReadyError before the first import.
     */
    execute(): ReadonlyMap<string, SnowDepths> {
        const { version } = this.index;
        const now = this.now();
        if (!this.last || this.last.version !== version || this.last.expiresAt <= now) {
            this.last = { version, expiresAt: now + LIFETIME_MS, depths: this.findOrNone(new Date(now)) };
        }
        return this.last.depths;
    }

    /** The list of ski areas is of use without the snow depths too. */
    private findOrNone(now: Date): ReadonlyMap<string, SnowDepths> {
        const areas = this.listSkiAreas.execute().items;
        try {
            return this.find(areas, now);
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.error(`Stored snow depths could not be read: ${error}`, { error });
            return new Map();
        }
    }

    private find(areas: readonly SkiArea[], now: Date): Map<string, SnowDepths> {
        const oldest = oldestSnowMeasurement(now);
        const networks = this.networks.map(({ id, coverage }) => ({
            coverage,
            measurements: this.store.findLatest(id, WORLD, oldest, startOfSeason(now)),
        }));
        const depths = new Map<string, SnowDepths>();
        for (const area of areas) {
            const box = snowStationBox(area);
            const candidates = networks
                .filter(({ coverage }) => coverage.intersects(box))
                .flatMap(({ measurements }) => measurements.filter(({ location }) => box.contains(location)));
            const snowDepths = mountainAndValley(area, selectSnowMeasurements(area, candidates, now));
            if (snowDepths.mountain || snowDepths.valley) depths.set(area.id, snowDepths);
        }
        return depths;
    }
}
