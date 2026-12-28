import { describe, expect, it } from 'vitest';
import { WEB_MERCATOR, fromWebMercator } from '@/domain/projections/web-mercator';

describe('WEB_MERCATOR (EPSG:3857)', () => {
    it.each([
        [0, 0, 0, 0],
        [180, 85.0511287798, 20037508.34, 20037508.34],
        // example of EPSG Guidance Note 7-2: 24°22'54.433" N, 100°20'00" W
        [-100.3333333, 24.3817869, -11169055.58, 2800000],
    ])('projects lon %f, lat %f', (lon, lat, x, y) => {
        const point = WEB_MERCATOR.forward({ lon, lat });

        expect(Math.abs(point.x - x)).toBeLessThan(0.1);
        expect(Math.abs(point.y - y)).toBeLessThan(0.1);
    });

    it('finds the place again', () => {
        const { x, y } = WEB_MERCATOR.forward({ lon: 12.4, lat: 47.45 });
        const place = fromWebMercator(x, y);
        expect(place.lon).toBeCloseTo(12.4, 9);
        expect(place.lat).toBeCloseTo(47.45, 9);
    });
});
