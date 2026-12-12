import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeriodicImportScheduler } from '@/adapters/in/scheduler/periodic-import-scheduler';
import type { ImportSkiDataResult } from '@/application/usecases/import-ski-data-use-case';
import { FakeLogger } from '~/fakes/fake-logger';

describe('PeriodicImportScheduler', () => {
    afterEach(() => vi.useRealTimers());

    it('runs at start and then periodically', async () => {
        vi.useFakeTimers();
        const execute = vi.fn(async (): Promise<ImportSkiDataResult> => Promise.resolve({ status: 'up-to-date', version: 'v1' }));
        const log = new FakeLogger();
        const scheduler = new PeriodicImportScheduler({ execute }, log, 1000);

        scheduler.start();
        await vi.advanceTimersByTimeAsync(2500);
        scheduler.stop();
        await vi.advanceTimersByTimeAsync(5000);

        expect(execute).toHaveBeenCalledTimes(3);
        expect(log.messages('info')).toHaveLength(3);
    });

    it('skips overlapping runs', async () => {
        let finish = (): void => undefined;
        const execute = vi.fn(
            async (): Promise<ImportSkiDataResult> =>
                new Promise((resolve) => (finish = (): void => resolve({ status: 'up-to-date', version: 'v1' })))
        );
        const scheduler = new PeriodicImportScheduler({ execute }, new FakeLogger(), 1000);

        const first = scheduler.runOnce();
        const second = scheduler.runOnce();
        finish();
        await Promise.all([first, second]);

        expect(execute).toHaveBeenCalledTimes(1);
    });

    it('logs failures without rejecting', async () => {
        const log = new FakeLogger();
        const scheduler = new PeriodicImportScheduler({ execute: async () => Promise.reject(new Error('boom')) }, log, 1000);

        await expect(scheduler.runOnce()).resolves.toBeUndefined();
        expect(log.messages('error')).toHaveLength(1);
    });
});
