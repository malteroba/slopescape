import type { Logger } from '@/application/ports/logger';
import type { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';
import type { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import { CatalogNotReadyError } from '@/domain/errors';

const HOUR_MS = 60 * 60 * 1000;
/** While the ski areas are still being loaded after the start, or after an error that is not of a network. */
const RETRY_MS = 30 * 1000;

/**
 * Lets the snow depths that are due be collected, at the start and at every full hour, and then the past winters that are missing
 * be imported (ADR-0055). An import takes longer; the current values do not wait for it.
 */
export class SnowDepthScheduler {
    private timer: NodeJS.Timeout | undefined;
    private isImporting = false;
    private isWaiting = false;

    constructor(
        private readonly collector: Pick<CollectSnowDepthsUseCase, 'execute'>,
        private readonly importer: Pick<ImportSnowDepthsUseCase, 'execute'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    start(): void {
        if (!this.timer) this.schedule(0);
    }

    stop(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
    }

    private schedule(delayMs: number): void {
        const timer = setTimeout(() => void this.run(timer), delayMs);
        timer.unref();
        this.timer = timer;
    }

    /** Never rejects. */
    private async run(timer: NodeJS.Timeout): Promise<void> {
        const succeeded = await this.collect();
        // stopped meanwhile
        if (this.timer !== timer) return;
        if (succeeded) void this.importArchives();
        this.schedule(succeeded ? HOUR_MS - (this.now() % HOUR_MS) : RETRY_MS);
    }

    /** Never rejects. */
    private async importArchives(): Promise<void> {
        if (this.isImporting) return;
        this.isImporting = true;
        try {
            await this.importer.execute();
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Past snow depths cannot be imported: ${error}`, { error });
        } finally {
            this.isImporting = false;
        }
    }

    private async collect(): Promise<boolean> {
        const startedAt = this.now();
        try {
            const { networks, stations, failed } = await this.collector.execute();
            this.isWaiting = false;
            if (networks.length === 0) return true;
            const durationMs = this.now() - startedAt;
            const data = { networks, stations, failed, durationMs };
            this.log.info(`Collected the snow depths of ${stations} stations in ${durationMs} ms`, data);
            return true;
        } catch (reason) {
            if (reason instanceof CatalogNotReadyError) {
                // normal after the start, said once
                if (!this.isWaiting) this.log.info('Snow depths are collected once the ski areas are loaded');
                this.isWaiting = true;
                return false;
            }
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.warn(`Snow depths could not be collected: ${error}`, { error });
            return false;
        }
    }
}
