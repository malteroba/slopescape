import { afterEach, describe, expect, it, vi } from 'vitest';
import { layerName, logDuration } from '@/application/services/log-duration';

describe('logDuration', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    afterEach(() => log.mockClear());

    it('returns the result and logs the duration with a detail', () => {
        expect(
            logDuration(
                'Job done',
                () => 42,
                (value) => `${value} things`
            )
        ).toBe(42);

        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Job done in \d+ms \(42 things\)$/));
    });

    it('times a promise until it settles', async () => {
        await expect(logDuration('Async job done', async () => 'done')).resolves.toBe('done');
        expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Async job done in \d+ms$/));

        await expect(logDuration('Failing job done', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
        expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/^Failing job done in \d+ms$/));
    });

    it('names layers after their build kind', () => {
        expect(layerName('trees')).toBe('Trees layer');
        expect(layerName('avalanche-barriers')).toBe('Avalanche barriers layer');
    });
});
