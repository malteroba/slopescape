import { describe, expect, it, vi } from 'vitest';
import { ExpiringCache } from '@/application/services/expiring-cache';

describe('ExpiringCache', () => {
    it('shares a load and keeps its value until it expires', async () => {
        let now = 0;
        const cache = new ExpiringCache<number>(100, () => now);
        const load = vi.fn(async () => load.mock.calls.length);

        expect(await Promise.all([cache.get('a', load), cache.get('a', load)])).toEqual([1, 1]);
        now = 99;
        expect(await cache.get('a', load)).toBe(1);
        now = 100;
        expect(await cache.get('a', load)).toBe(2);
        expect(await cache.get('b', load)).toBe(3);
    });

    it('does not keep a failure', async () => {
        const cache = new ExpiringCache<string>(100, () => 0);
        await expect(cache.get('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
        expect(await cache.get('a', async () => 'up')).toBe('up');
    });
});
