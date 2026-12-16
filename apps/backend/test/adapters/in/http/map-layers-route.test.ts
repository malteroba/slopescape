import { describe, expect, it } from 'vitest';
import { toPoiDto } from '@/adapters/in/http/map-layers-route';

describe('toPoiDto (FR-FEAT-017)', () => {
    it('passes type, capacity, fee and operator of a parking lot, also a free one', () => {
        expect(
            toPoiDto({
                id: 'way/1',
                category: 'transport',
                kind: 'parking',
                position: [9.8812345, 47.2812345],
                parkingType: 'surface',
                capacity: 200,
                fee: false,
                operator: 'Gemeinde Warth',
            })
        ).toEqual({
            id: 'way/1',
            category: 'transport',
            kind: 'parking',
            position: [expect.closeTo(9.88123, 5), expect.closeTo(47.28123, 5)],
            parkingType: 'surface',
            capacity: 200,
            fee: false,
            operator: 'Gemeinde Warth',
        });
    });
});
