import { describe, expect, it } from 'vitest';
import { polylineCoordinates, toPolyline } from '@/domain/ski-feature';

describe('polyline', () => {
    it('stores coordinates as micro-degrees and restores them', () => {
        const line = toPolyline([
            { lon: 9.870_000_4, lat: -47.27 },
            { lon: 180, lat: 90 },
        ]);

        expect([...line]).toEqual([9_870_000, -47_270_000, 180_000_000, 90_000_000]);
        expect(polylineCoordinates(line)).toEqual([
            [9.87, -47.27],
            [180, 90],
        ]);
    });
});
