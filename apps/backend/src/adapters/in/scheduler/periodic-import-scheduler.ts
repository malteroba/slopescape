import type { Logger } from '@/application/ports/logger';
import type { ImportSkiDataResult } from '@/application/usecases/import-ski-data-use-case';

export interface ImportRunner {
    execute(): Promise<ImportSkiDataResult>;
}

/**
 * Runs the ski-data import at start and then periodically. A run only checks the upstream build
 * metadata; files are downloaded only for a new build. Overlapping runs are skipped.
 */
export class PeriodicImportScheduler {
    private timer: NodeJS.Timeout | undefined;
    private running: Promise<void> | undefined;

    constructor(
        private readonly importer: ImportRunner,
        private readonly log: Logger,
        private readonly intervalMs: number
    ) {}

    start(): void {
        if (this.timer) return;
        void this.runOnce();
        this.timer = setInterval(() => void this.runOnce(), this.intervalMs);
        this.timer.unref();
    }

    stop(): void {
        clearInterval(this.timer);
        this.timer = undefined;
    }

    /** Runs one import unless one is already running; never rejects. */
    runOnce(): Promise<void> {
        this.running ??= this.run().finally(() => (this.running = undefined));
        return this.running;
    }

    private async run(): Promise<void> {
        const startedAt = Date.now();
        try {
            const result = await this.importer.execute();
            const durationMs = Date.now() - startedAt;
            this.log.info(`Ski data import finished in ${durationMs} ms`, { ...result, durationMs });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.log.error(`Ski data import failed (${message}); keeping previous catalog`, {
                error: message,
                stack: error instanceof Error ? error.stack : undefined,
                durationMs: Date.now() - startedAt,
            });
        }
    }
}
