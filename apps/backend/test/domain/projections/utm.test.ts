import { describe, expect, it } from 'vitest';
import { distanceKm } from '@/domain/geo-distance';
import { fromUtm } from '@/domain/projections/utm';

describe('fromUtm', () => {
    it('is exact on the central meridian', () => {
        const { lon, lat } = fromUtm(32, 500_000, 0);
        expect(lon).toBeCloseTo(9, 9);
        expect(lat).toBeCloseTo(0, 9);
    });

    it('finds a place away from it', () => {
        // Andalo in the Trentino, a village at 46.17° N, 11.00° E
        const andalo = fromUtm(32, 654_463, 5_115_044);
        expect(distanceKm(andalo, { lon: 11.0, lat: 46.17 })).toBeLessThan(1);
    });
});
