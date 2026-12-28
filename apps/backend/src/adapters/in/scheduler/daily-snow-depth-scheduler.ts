import type { Logger } from '@/application/ports/logger';
import type { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** 11:00 UTC: the observers in Europe have reported, and DWD and Météo-France have published the day before. */
const START_MS = 11 * HOUR_MS;
const MAX_RETRIES = 3;

/**
 * Collects the snow depths once a day, not at the start: a restart would ask all networks again. Networks that fail are asked
 * again up to three times, an hour apart, since some have no archive.
 */
export class DailySnowDepthScheduler {
    private timer: NodeJS.Timeout | undefined;

    constructor(
        private readonly collector: Pick<CollectSnowDepthsUseCase, 'execute'>,
        private readonly log: Logger,
        private readonly now: () => number = Date.now
    ) {}

    start(): void {
        if (!this.timer) this.scheduleDaily(0);
    }

    stop(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
    }

    /** @param pauseMs Shortest time until then. After a run, so that a timer that fired a little early does not run twice. */
    private scheduleDaily(pauseMs: number): void {
        const untilStart = DAY_MS - ((this.now() - START_MS) % DAY_MS);
        this.schedule(untilStart < pauseMs ? untilStart + DAY_MS : untilStart, MAX_RETRIES);
    }

    private schedule(delayMs: number, retries: number, networks?: readonly string[]): void {
        const timer = setTimeout(() => void this.run(timer, retries, networks), delayMs);
        timer.unref();
        this.timer = timer;
    }

    /** Never rejects. */
    private async run(timer: NodeJS.Timeout, retries: number, networks?: readonly string[]): Promise<void> {
        const missing = await this.collect(networks);
        // stopped meanwhile
        if (this.timer !== timer) return;
        if (missing === 'none' || retries === 0) this.scheduleDaily(HOUR_MS);
        else this.schedule(HOUR_MS, retries - 1, missing === 'all' ? undefined : missing);
    }

    private async collect(networks?: readonly string[]): Promise<'none' | 'all' | readonly string[]> {
        const startedAt = this.now();
        try {
            const { stations, failed } = await this.collector.execute(networks);
            const durationMs = this.now() - startedAt;
            this.log.info(`Collected the snow depths of ${stations} stations in ${durationMs} ms`, { stations, failed, durationMs });
            return failed.length > 0 ? failed : 'none';
        } catch (reason) {
            const error = reason instanceof Error ? reason.message : String(reason);
            this.log.error(`Collecting the snow depths failed: ${error}`, { error });
            return networks ?? 'all';
        }
    }
}
