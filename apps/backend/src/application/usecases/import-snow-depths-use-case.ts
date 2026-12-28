import type { Logger } from '@/application/ports/logger';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import { isRecordable, snowCollectionArea } from '@/domain/snow-depth';

export interface ImportSnowDepthsResult {
    readonly stations: number;
    readonly measurements: number;
}

/**
 * Stores the past snow depths of a network for the stations the server collects too (ADR-0055). Each part is stored when it is
 * read, and values that are there already stay, so an import that was interrupted can simply be run again.
 */
export class ImportSnowDepthsUseCase {
    constructor(
        private readonly catalog: Pick<SkiAreaCatalog, 'load'>,
        private readonly store: Pick<SnowDepthStore, 'add'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /** @throws Error without a ski-area catalog: it decides which stations are needed. */
    async execute(archive: SnowDepthArchive, from: Date): Promise<ImportSnowDepthsResult> {
        const snapshot = await this.catalog.load();
        if (!snapshot) throw new Error('No ski-area catalog in the cache; import it first (npm run import:skidata).');
        const stations = new Set<string>();
        let count = 0;
        for await (const part of archive.read(snowCollectionArea(snapshot.areas), from)) {
            const now = new Date(this.now());
            const measurements = part.filter((measurement) => isRecordable(measurement, now));
            this.store.add(archive.id, measurements);
            for (const { stationId } of measurements) stations.add(stationId);
            count += measurements.length;
            this.log.info(`${archive.id}: ${count} snow depths of ${stations.size} stations`, { source: archive.id });
        }
        return { stations: stations.size, measurements: count };
    }
}
