import type { CleanUpCacheUseCase } from '@/application/usecases/clean-up-cache-use-case';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Cleans up the cache at the start and then once a day. */
export class CacheCleanupScheduler {
    private timer: NodeJS.Timeout | undefined;

    constructor(private readonly cleanUp: Pick<CleanUpCacheUseCase, 'execute'>) {}

    start(): void {
        if (this.timer) return;
        void this.cleanUp.execute();
        this.timer = setInterval(() => void this.cleanUp.execute(), DAY_MS);
        this.timer.unref();
    }

    stop(): void {
        clearInterval(this.timer);
        this.timer = undefined;
    }
}
