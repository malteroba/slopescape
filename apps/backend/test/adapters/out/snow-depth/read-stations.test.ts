import { describe, expect, it, vi } from 'vitest';
import { HttpStatusError } from '@/adapters/out/http/json-client';
import { readStations } from '@/adapters/out/snow-depth/read-stations';
import { measurement } from '~/fakes/fake-weather';

const stations = Array.from({ length: 20 }, (_, i) => i);

describe('readStations (NFR-RESIL-002)', () => {
    it('reads one station after the other and leaves out those that fail', async () => {
        let running = 0;
        let most = 0;
        const found = await readStations(stations, async (i) => {
            most = Math.max(most, ++running);
            await Promise.resolve();
            running--;
            if (i % 2 === 0) throw new Error('missing');
            return [measurement({ stationId: String(i) })];
        });
        expect(found).toHaveLength(10);
        expect(most).toBe(1);
    });

    it('goes on past any number of stations without a file', async () => {
        const read = vi.fn((i: number) => (i < 19 ? Promise.reject(new HttpStatusError('test', 404)) : Promise.resolve([measurement()])));
        expect(await readStations(stations, read)).toHaveLength(1);
    });

    it('gives up on an outage', async () => {
        const read = vi.fn((i: number) => (i < 3 ? Promise.resolve([measurement()]) : Promise.reject(new Error('down'))));
        await expect(readStations(stations, read)).rejects.toThrow('down');
        expect(read).toHaveBeenCalledTimes(8);
    });

    it.each([403, 429])('stops at once if the network refuses with %i', async (status) => {
        const read = vi.fn(() => Promise.reject(new HttpStatusError('test', status)));
        await expect(readStations(stations, read)).rejects.toThrow(`HTTP ${status}`);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('fails if no station could be read, but not without stations', async () => {
        await expect(readStations([1], () => Promise.reject(new Error('down')))).rejects.toThrow('down');
        expect(await readStations([], () => Promise.reject(new Error('down')))).toEqual([]);
    });
});
