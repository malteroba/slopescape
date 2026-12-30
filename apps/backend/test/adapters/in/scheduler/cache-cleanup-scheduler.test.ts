import { afterEach, describe, expect, it, vi } from 'vitest';
import { CacheCleanupScheduler } from '@/adapters/in/scheduler/cache-cleanup-scheduler';

const HOUR_MS = 60 * 60 * 1000;

describe('CacheCleanupScheduler', () => {
    afterEach(() => vi.useRealTimers());

    it('runs at the start and then once a day until it is stopped', async () => {
        vi.useFakeTimers();
        const execute = vi.fn(async () => undefined);
        const scheduler = new CacheCleanupScheduler({ execute });

        scheduler.start();
        expect(execute).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(25 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(2);
        scheduler.stop();
        await vi.advanceTimersByTimeAsync(48 * HOUR_MS);

        expect(execute).toHaveBeenCalledTimes(2);
    });
});
