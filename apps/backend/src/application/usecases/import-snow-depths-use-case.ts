import type { Logger } from '@/application/ports/logger';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { GeoArea } from '@/domain/bounding-box';
import { type SnowMeasurement, isRecordable, snowCollectionArea, startOfWinters } from '@/domain/snow-depth';

/** The rating counts the last ten complete winters (ADR-0054). */
const WINTERS = 10;
/** An archive in trouble is left alone for a day; nobody waits for it. */
const RETRY_MS = 24 * 60 * 60 * 1000;
/** Written at once, in a few milliseconds: visitors are served in between. */
const BATCH_SIZE = 500;

/** Fills the database with the past winters of the stations around the ski areas, once for each network (ADR-0055). */
export class ImportSnowDepthsUseCase {
    private readonly failedAt = new Map<string, number>();

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly archives: readonly SnowDepthArchive[],
        private readonly store: Pick<SnowDepthStore, 'add' | 'importedFrom' | 'markImported'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Imports the archives that have not been yet, one after the other. One that is interrupted starts again the next time.
     *
     * @throws CatalogNotReadyError before the first import of the ski areas.
     */
    async execute(): Promise<void> {
        const area = snowCollectionArea(this.index.current().entries.map((entry) => entry.area));
        const from = startOfWinters(new Date(this.now()), WINTERS);
        for (const archive of this.archives) {
            if (this.isDue(archive, from)) await this.import(archive, area, from);
        }
    }

    private isDue({ id }: SnowDepthArchive, from: Date): boolean {
        const importedFrom = this.store.importedFrom(id);
        if (importedFrom && importedFrom <= from) return false;
        return this.now() - (this.failedAt.get(id) ?? -Infinity) >= RETRY_MS;
    }

    private async import(archive: SnowDepthArchive, area: GeoArea, from: Date): Promise<void> {
        const { id } = archive;
        const startedAt = this.now();
        this.log.info(`Importing the past snow depths of ${id}`, { source: id });
        try {
            const stations = new Set<string>();
            let count = 0;
            for await (const part of archive.read(area, from)) {
                const now = new Date(this.now());
                const measurements = part.filter((measurement) => isRecordable(measurement, now));
                await this.addInBatches(id, measurements);
                for (const { stationId } of measurements) stations.add(stationId);
                count += measurements.length;
            }
            this.store.markImported(id, from);
            const data = { source: id, stations: stations.size, measurements: count, durationMs: this.now() - startedAt };
            this.log.info(`Imported ${count} past snow depths of ${stations.size} stations of ${id} in ${data.durationMs} ms`, data);
        } catch (reason) {
            this.failedAt.set(id, this.now());
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Past snow depths of ${id} could not be imported, next attempt in a day: ${error}`, { source: id, error });
        }
    }

    private async addInBatches(network: string, measurements: readonly SnowMeasurement[]): Promise<void> {
        for (let i = 0; i < measurements.length; i += BATCH_SIZE) {
            this.store.add(network, measurements.slice(i, i + BATCH_SIZE));
            await new Promise((resolve) => setImmediate(resolve));
        }
    }
}
