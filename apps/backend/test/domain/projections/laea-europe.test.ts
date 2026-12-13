import { describe, expect, it } from 'vitest';
import { LAEA_EUROPE } from '@/domain/projections/laea-europe';

describe('LAEA_EUROPE (EPSG:3035)', () => {
    it('matches the example of EPSG Guidance Note 7-2', () => {
        const { x, y } = LAEA_EUROPE.forward({ lon: 5, lat: 50 });

        expect(x).toBeCloseTo(3_962_799.45, 1);
        expect(y).toBeCloseTo(2_999_718.85, 1);
    });

    it('maps the projection centre to the false origin', () => {
        const { x, y } = LAEA_EUROPE.forward({ lon: 10, lat: 52 });

        expect(x).toBeCloseTo(4_321_000, 6);
        expect(y).toBeCloseTo(3_210_000, 6);
    });

    it('places Obertauern in the BEV tile N2650000 E4550000', () => {
        const { x, y } = LAEA_EUROPE.forward({ lon: 13.53, lat: 47.255 });

        expect([Math.floor(x / 50_000) * 50_000, Math.floor(y / 50_000) * 50_000]).toEqual([4_550_000, 2_650_000]);
    });
});
