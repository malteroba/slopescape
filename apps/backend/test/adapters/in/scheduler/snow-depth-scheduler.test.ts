import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnowDepthScheduler } from '@/adapters/in/scheduler/snow-depth-scheduler';
import type { CollectSnowDepthsResult } from '@/application/usecases/collect-snow-depths-use-case';
import { FakeLogger } from '~/fakes/fake-logger';

const MINUTE_MS = 60 * 1000;

describe('SnowDepthScheduler (ADR-0055)', () => {
    const execute = vi.fn<() => Promise<CollectSnowDepthsResult>>();
    const importArchives = vi.fn<() => Promise<void>>();
    let scheduler: SnowDepthScheduler;

    beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-28T09:30:00Z') });
        execute.mockReset().mockResolvedValue({ networks: ['slf'], stations: 5, failed: [] });
        importArchives.mockReset().mockResolvedValue();
        scheduler = new SnowDepthScheduler({ execute }, { execute: importArchives }, new FakeLogger());
        scheduler.start();
    });
    afterEach(() => {
        scheduler.stop();
        vi.useRealTimers();
    });

    it('runs at the start and at every full hour', async () => {
        await vi.advanceTimersByTimeAsync(29 * MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(2 * MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(60 * MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(3);
    });

    it('tries again soon if there are no ski areas yet', async () => {
        execute.mockRejectedValueOnce(new Error('not ready'));
        await vi.advanceTimersByTimeAsync(MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(2);
    });

    it('imports past winters after the current values, once at a time, and collects meanwhile', async () => {
        let finish: (() => void) | undefined;
        importArchives.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        execute.mockRejectedValueOnce(new Error('not ready'));
        await vi.advanceTimersByTimeAsync(0);
        expect(importArchives).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(31 * MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(3);
        expect(importArchives).toHaveBeenCalledTimes(1);
        finish?.();
        await vi.advanceTimersByTimeAsync(60 * MINUTE_MS);
        expect(importArchives).toHaveBeenCalledTimes(2);
    });

    it('goes on after an import that failed', async () => {
        importArchives.mockRejectedValueOnce(new Error('disk full'));
        await vi.advanceTimersByTimeAsync(31 * MINUTE_MS);
        expect(importArchives).toHaveBeenCalledTimes(2);
    });

    it('stops, also during a run', async () => {
        execute.mockImplementation(() => {
            scheduler.stop();
            return Promise.resolve({ networks: [], stations: 0, failed: [] });
        });
        await vi.advanceTimersByTimeAsync(300 * MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(1);
    });
});
