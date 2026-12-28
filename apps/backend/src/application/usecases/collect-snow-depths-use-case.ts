import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { snowCollectionArea } from '@/domain/snow-depth';

export interface CollectSnowDepthsResult {
    /** Stations read. */
    readonly stations: number;
    /** Ids of the networks that did not answer. */
    readonly failed: readonly string[];
}

/** Reads every station around the downhill ski areas, whether somebody looks or not; the sources store what they read (ADR-0055). */
export class CollectSnowDepthsUseCase {
    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly sources: readonly SnowDepthSource[],
        private readonly log: Logger
    ) {}

    /**
     * @param networks Ids of the networks to read, all if missing.
     * @throws CatalogNotReadyError before the first import.
     */
    async execute(networks?: readonly string[]): Promise<CollectSnowDepthsResult> {
        const areas = this.index.current().entries.map((entry) => entry.area);
        const area = snowCollectionArea(areas.filter(({ activities }) => activities.includes('downhill')));
        const sources = this.sources.filter(({ id }) => networks?.includes(id) ?? true);
        const results = await Promise.allSettled(sources.map((source) => source.readLatest(area)));
        let stations = 0;
        const failed: string[] = [];
        results.forEach((result, i) => {
            const { id } = sources[i]!;
            if (result.status === 'fulfilled') {
                stations += result.value.length;
                this.log.debug(`Read ${result.value.length} snow depths of ${id}`, { source: id, stations: result.value.length });
                return;
            }
            const error = result.reason instanceof Error ? result.reason.message : String(result.reason);
            this.log.warn(`Snow depths of ${id} could not be collected: ${error}`, { source: id, error });
            failed.push(id);
        });
        return { stations, failed };
    }
}
