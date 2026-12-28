import type { Logger } from '@/application/ports/logger';
import type { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';
import type { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import type { RateSnowReliabilityUseCase } from '@/application/usecases/rate-snow-reliability-use-case';
import { CatalogNotReadyError } from '@/domain/errors';

const HOUR_MS = 60 * 60 * 1000;
/** While the ski areas are still being loaded after the start, or after an error that is not of a network. */
const RETRY_MS = 5 * 1000;

/**
 * Lets the snow depths that are due be collected, at the start and at every full hour, and then the past winters that are missing
 * be imported (ADR-0055). The snow reliability is calculated first, from what is stored, and again after an import (ADR-0054). An import
 * takes longer; the current values do not wait for it.
 */
export class SnowDepthScheduler {
    private timer: NodeJS.Timeout | undefined;
    private isUpdating = false;
    private isWaiting = false;

    constructor(
        private readonly collector: Pick<CollectSnowDepthsUseCase, 'execute'>,
        private readonly importer: Pick<ImportSnowDepthsUseCase, 'execute'>,
        private readonly rater: Pick<RateSnowReliabilityUseCase, 'execute'>,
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
        // the networks take a while to answer, the calculation a few seconds
        if (!this.isUpdating) await this.rate();
        if (this.timer !== timer) return;
        const succeeded = await this.collect();
        // stopped meanwhile
        if (this.timer !== timer) return;
        if (succeeded) void this.updatePastWinters();
        this.schedule(succeeded ? HOUR_MS - (this.now() % HOUR_MS) : RETRY_MS);
    }

    /** Never rejects. */
    private async updatePastWinters(): Promise<void> {
        if (this.isUpdating) return;
        this.isUpdating = true;
        try {
            await this.importer.execute();
            await this.rater.execute();
        } catch (reason) {
            this.warnOfPastWinters(reason);
        } finally {
            this.isUpdating = false;
        }
    }

    /** Never rejects. */
    private async rate(): Promise<void> {
        try {
            await this.rater.execute();
        } catch (reason) {
            // `collect` tells it
            if (!(reason instanceof CatalogNotReadyError)) this.warnOfPastWinters(reason);
        }
    }

    private warnOfPastWinters(reason: unknown): void {
        const error = reason instanceof Error ? reason.message : String(reason);
        this.log.warn(`Past winters cannot be imported or rated: ${error}`, { error });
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
