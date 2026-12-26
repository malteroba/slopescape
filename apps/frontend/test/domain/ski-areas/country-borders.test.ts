import { describe, expect, it } from 'vitest';
import { decodeBorders } from '@/domain/ski-areas/country-borders';

describe('decodeBorders (FR-SEARCH-017)', () => {
    it('adds up the differences between the points of each line', () => {
        const lines = [
            [9500, 47300, 10, -20, -5, 0],
            [-70000, -33000, 0, 1],
        ];
        expect(decodeBorders({ scale: 1000, lines })).toEqual([
            [
                { lon: 9.5, lat: 47.3 },
                { lon: 9.51, lat: 47.28 },
                { lon: 9.505, lat: 47.28 },
            ],
            [
                { lon: -70, lat: -33 },
                { lon: -70, lat: -32.999 },
            ],
        ]);
    });
});
