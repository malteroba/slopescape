import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnowDepthScheduler } from '@/adapters/in/scheduler/snow-depth-scheduler';
import type { CollectSnowDepthsResult } from '@/application/usecases/collect-snow-depths-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';

const MINUTE_MS = 60 * 1000;

describe('SnowDepthScheduler (ADR-0055)', () => {
    const execute = vi.fn<() => Promise<CollectSnowDepthsResult>>();
    const importArchives = vi.fn<() => Promise<void>>();
    const rate = vi.fn<() => Promise<void>>();
    let scheduler: SnowDepthScheduler;
    let log: FakeLogger;

    beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-28T09:30:00Z') });
        execute.mockReset().mockResolvedValue({ networks: ['slf'], stations: 5, failed: [] });
        importArchives.mockReset().mockResolvedValue();
        rate.mockReset().mockResolvedValue();
        log = new FakeLogger();
        scheduler = new SnowDepthScheduler({ execute }, { execute: importArchives }, { execute: rate }, log);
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

    it('waits for the ski areas after the start and says so once', async () => {
        execute.mockRejectedValueOnce(new CatalogNotReadyError()).mockRejectedValueOnce(new CatalogNotReadyError());
        await vi.advanceTimersByTimeAsync(MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(3);
        expect(log.messages('info').filter((message) => message.includes('once the ski areas are loaded'))).toHaveLength(1);
        expect(log.messages('warn')).toEqual([]);
    });

    it('warns about any other error and tries again soon', async () => {
        execute.mockRejectedValueOnce(new Error('disk full'));
        await vi.advanceTimersByTimeAsync(MINUTE_MS);
        expect(execute).toHaveBeenCalledTimes(2);
        expect(log.messages('warn')).toEqual(['Snow depths could not be collected: disk full']);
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

    it('rates the ski areas first, as the networks and an import take longer, and again after the import', async () => {
        const order: string[] = [];
        rate.mockImplementation(() => Promise.resolve(void order.push('rate')));
        importArchives.mockImplementation(() => Promise.resolve(void order.push('import')));
        execute.mockImplementation(() => {
            order.push('collect');
            return Promise.resolve({ networks: [], stations: 0, failed: [] });
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(order).toEqual(['rate', 'collect', 'import', 'rate']);
    });

    it('collects although the ski areas cannot be rated, and warns unless they are only not loaded yet', async () => {
        rate.mockRejectedValueOnce(new CatalogNotReadyError()).mockRejectedValueOnce(new Error('disk full'));
        await vi.advanceTimersByTimeAsync(0);
        expect(execute).toHaveBeenCalledTimes(1);
        expect(log.messages('warn')).toEqual(['Past winters cannot be imported or rated: disk full']);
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
