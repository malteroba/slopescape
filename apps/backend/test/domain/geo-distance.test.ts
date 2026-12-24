import { describe, expect, it } from 'vitest';
import { boxAround, distanceKm } from '@/domain/geo-distance';

describe('distanceKm', () => {
    it('measures along the surface of the earth', () => {
        expect(distanceKm({ lon: 0, lat: 0 }, { lon: 0, lat: 1 })).toBeCloseTo(111.2, 1);
        expect(distanceKm({ lon: 10, lat: 60 }, { lon: 11, lat: 60 })).toBeCloseTo(55.6, 1);
    });
});

describe('boxAround', () => {
    it('reaches the radius in every direction', () => {
        const centre = { lon: 9.9, lat: 47.3 };
        const box = boxAround(centre, 10);
        expect(distanceKm(centre, { lon: box.minLon, lat: centre.lat })).toBeCloseTo(10, 1);
        expect(distanceKm(centre, { lon: centre.lon, lat: box.maxLat })).toBeCloseTo(10, 1);
    });

    it('stays inside the world', () => {
        expect(boxAround({ lon: 179.99, lat: 70 }, 10).maxLon).toBe(180);
    });
});
