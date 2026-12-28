import type { Logger } from '@/application/ports/logger';
import type { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';

const HOUR_MS = 60 * 60 * 1000;
/** After an error that is not of a network, mostly because the ski areas are still being loaded after the start. */
const RETRY_MS = 30 * 1000;

/** Lets the snow depths that are due be collected: at the start and at every full hour (ADR-0055). */
export class SnowDepthScheduler {
    private timer: NodeJS.Timeout | undefined;

    constructor(
        private readonly collector: Pick<CollectSnowDepthsUseCase, 'execute'>,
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
        this.schedule(succeeded ? HOUR_MS - (this.now() % HOUR_MS) : RETRY_MS);
    }

    private async collect(): Promise<boolean> {
        const startedAt = this.now();
        try {
            const { networks, stations, failed } = await this.collector.execute();
            if (networks.length === 0) return true;
            const durationMs = this.now() - startedAt;
            const data = { networks, stations, failed, durationMs };
            this.log.info(`Collected the snow depths of ${stations} stations in ${durationMs} ms`, data);
            return true;
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.info(`Snow depths cannot be collected yet: ${error}`, { error });
            return false;
        }
    }
}
