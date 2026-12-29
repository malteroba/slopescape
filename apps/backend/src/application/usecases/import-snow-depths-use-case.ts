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
/** New editions come about once a year. */
const CHECK_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
/** Written at once, in a few milliseconds: visitors are served in between. */
const BATCH_SIZE = 500;

/**
 * Fills the database with the past winters of the stations around the ski areas and keeps them up to date (ADR-0055): the archive of a
 * network is read again after each winter and when it has a new edition. Always all winters, which also closes older gaps.
 */
export class ImportSnowDepthsUseCase {
    private readonly failedAt = new Map<string, number>();

    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly archives: readonly SnowDepthArchive[],
        private readonly store: Pick<SnowDepthStore, 'add' | 'archiveImport' | 'markImported' | 'markChecked'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Imports the archives that are due, one after the other. One that is interrupted starts again the next time.
     *
     * @throws CatalogNotReadyError before the first import of the ski areas.
     */
    async execute(): Promise<void> {
        const areas = this.index.current().entries.map((entry) => entry.area);
        const usual = snowCollectionArea(areas);
        const wide = snowCollectionArea(areas, { isSparse: true });
        const from = startOfWinters(new Date(this.now()), WINTERS);
        for (const archive of this.archives) {
            if (this.now() - (this.failedAt.get(archive.id) ?? -Infinity) >= RETRY_MS)
                await this.update(archive, archive.isSparse ? wide : usual, from);
        }
    }

    private async update(archive: SnowDepthArchive, area: GeoArea, from: Date): Promise<void> {
        const { id } = archive;
        const startedAt = new Date(this.now());
        try {
            const last = this.store.archiveImport(id);
            const isComplete =
                last !== undefined && last.from <= from && (archive.hasOnlyEditions || !this.hasWinterEndedSince(last.importedAt));
            const isChecked = !archive.readEdition || (last && startedAt.getTime() - last.checkedAt.getTime() < CHECK_INTERVAL_MS);
            if (isComplete && isChecked) return;
            // before the values: an edition published meanwhile is noticed the next time
            const edition = await archive.readEdition?.();
            if (isComplete && last.edition === edition) {
                this.store.markChecked(id, startedAt);
                return;
            }
            await this.import(archive, area, from);
            this.store.markImported(id, { from, importedAt: startedAt, edition });
        } catch (reason) {
            this.failedAt.set(id, this.now());
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Past snow depths of ${id} could not be imported, next attempt in a day: ${error}`, { source: id, error });
        }
    }

    private hasWinterEndedSince(time: Date): boolean {
        return time < startOfWinters(new Date(this.now()), 0);
    }

    private async import(archive: SnowDepthArchive, area: GeoArea, from: Date): Promise<void> {
        const { id } = archive;
        const startedAt = this.now();
        this.log.info(`Importing the past snow depths of ${id}`, { source: id });
        const stations = new Set<string>();
        let count = 0;
        for await (const part of archive.read(area, from)) {
            const now = new Date(this.now());
            const measurements = part.filter((measurement) => isRecordable(measurement, now));
            await this.addInBatches(id, measurements);
            for (const { stationId } of measurements) stations.add(stationId);
            count += measurements.length;
        }
        const data = { source: id, stations: stations.size, measurements: count, durationMs: this.now() - startedAt };
        this.log.info(`Imported ${count} past snow depths of ${stations.size} stations of ${id} in ${data.durationMs} ms`, data);
    }

    private async addInBatches(network: string, measurements: readonly SnowMeasurement[]): Promise<void> {
        for (let i = 0; i < measurements.length; i += BATCH_SIZE) {
            this.store.add(network, measurements.slice(i, i + BATCH_SIZE));
            await new Promise((resolve) => setImmediate(resolve));
        }
    }
}
