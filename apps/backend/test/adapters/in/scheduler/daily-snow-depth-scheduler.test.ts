import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DailySnowDepthScheduler } from '@/adapters/in/scheduler/daily-snow-depth-scheduler';
import type { CollectSnowDepthsResult } from '@/application/usecases/collect-snow-depths-use-case';
import { FakeLogger } from '~/fakes/fake-logger';

const HOUR_MS = 60 * 60 * 1000;
const DONE: CollectSnowDepthsResult = { stations: 5, failed: [] };
const FAILED: CollectSnowDepthsResult = { stations: 3, failed: ['slf'] };

describe('DailySnowDepthScheduler (ADR-0055)', () => {
    const execute = vi.fn<(networks?: readonly string[]) => Promise<CollectSnowDepthsResult>>();
    let scheduler: DailySnowDepthScheduler;

    beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-28T09:30:00Z') });
        execute.mockReset().mockResolvedValue(DONE);
        scheduler = new DailySnowDepthScheduler({ execute }, new FakeLogger());
        scheduler.start();
    });
    afterEach(() => {
        scheduler.stop();
        vi.useRealTimers();
    });

    it('collects at 11:00 UTC, once a day, and not at the start', async () => {
        await vi.advanceTimersByTimeAsync(1.4 * HOUR_MS);
        expect(execute).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(0.2 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(48 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(3);
    });

    it('asks only the failed networks again after an hour', async () => {
        execute.mockResolvedValueOnce(FAILED);
        await vi.advanceTimersByTimeAsync(4 * HOUR_MS);
        expect(execute.mock.calls).toEqual([[undefined], [['slf']]]);
    });

    it('gives up after three more attempts until the next day', async () => {
        execute.mockResolvedValue(FAILED);
        await vi.advanceTimersByTimeAsync(20 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(4);
        await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(5);
        expect(execute).toHaveBeenLastCalledWith(undefined);
    });

    it('tries again if there are no ski areas yet', async () => {
        execute.mockRejectedValueOnce(new Error('not ready'));
        await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
        expect(execute.mock.calls).toEqual([[undefined], [undefined]]);
    });

    it('does not run twice if the timer fires early', async () => {
        const early = new DailySnowDepthScheduler({ execute }, new FakeLogger(), () => Date.now() - 1000);
        scheduler.stop();
        early.start();
        vi.setSystemTime(new Date('2026-12-28T09:29:58Z'));
        await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
        early.stop();
        expect(execute).toHaveBeenCalledTimes(1);
    });

    it('stops, also during a run', async () => {
        execute.mockImplementation(() => {
            scheduler.stop();
            return Promise.resolve(FAILED);
        });
        await vi.advanceTimersByTimeAsync(72 * HOUR_MS);
        expect(execute).toHaveBeenCalledTimes(1);
    });
});
