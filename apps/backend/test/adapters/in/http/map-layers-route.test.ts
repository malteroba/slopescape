import { describe, expect, it } from 'vitest';
import { toBuildingDto, toBusRouteDto, toCliffDto, toPoiDto } from '@/adapters/in/http/map-layers-route';

describe('toPoiDto (FR-FEAT-017)', () => {
    it('passes type, capacity, fee and operator of a parking lot, also a free one', () => {
        expect(
            toPoiDto({
                id: 'way/1',
                category: 'transport',
                kind: 'parking',
                position: [9.8812341, 47.2812341],
                parkingType: 'surface',
                capacity: 200,
                fee: false,
                operator: 'Gemeinde Warth',
            })
        ).toEqual({
            id: 'way/1',
            category: 'transport',
            kind: 'parking',
            position: [9.881234, 47.281234],
            parkingType: 'surface',
            capacity: 200,
            fee: false,
            operator: 'Gemeinde Warth',
        });
    });

    it('passes the details of a ski service, also a shop without repair', () => {
        const details = {
            email: 'info@sport-ski.at',
            address: 'Römerweg 2, 5562 Obertauern',
            facebook: 'https://www.facebook.com/sportski',
            brand: 'Intersport',
            rentals: ['ski'],
            repair: false,
            sports: ['skiing'],
        };
        expect(toPoiDto({ id: 'node/1', category: 'ski-services', kind: 'ski', position: [9.88, 47.28], ...details })).toEqual({
            id: 'node/1',
            category: 'ski-services',
            kind: 'ski',
            position: [9.88, 47.28],
            ...details,
        });
    });

    it('passes place and specialities of medical places', () => {
        const details = { locationNote: 'Neben der Kassa', indoor: false, specialities: ['general'] };

        expect(toPoiDto({ id: 'node/1', category: 'safety', kind: 'doctors', position: [9.88, 47.28], ...details })).toMatchObject(details);
    });
});

describe('toBusRouteDto (FR-FEAT-020)', () => {
    it('passes the mapped tags and rounds stops and lines to 6 decimals', () => {
        expect(
            toBusRouteDto({
                id: 'relation/1',
                ref: '40',
                to: 'Damüls',
                stops: [{ id: 'node/2', position: [9.123456789, 47.1] }],
                lines: [
                    [
                        [9.1, 47.123456789],
                        [9.2, 47.2],
                    ],
                ],
            })
        ).toEqual({
            id: 'relation/1',
            ref: '40',
            to: 'Damüls',
            stops: [{ id: 'node/2', position: [9.123457, 47.1] }],
            lines: [
                [
                    [9.1, 47.123457],
                    [9.2, 47.2],
                ],
            ],
        });
    });
});

describe('coordinates of lines and rings', () => {
    it('rounds the ring and the position of buildings to 6 decimals', () => {
        const ring: [number, number][] = [
            [9.1234567, 47.1],
            [9.2, 47.1],
            [9.2, 47.2000004],
        ];
        expect(toBuildingDto({ id: 'way/1', category: 'other', shape: { type: 'footprint', ring } }).shape).toEqual({
            type: 'footprint',
            ring: [
                [9.123457, 47.1],
                [9.2, 47.1],
                [9.2, 47.2],
            ],
        });
        expect(toBuildingDto({ id: 'node/1', category: 'other', shape: { type: 'point', position: [9.1234567, 47.1] } }).shape).toEqual({
            type: 'point',
            position: [9.123457, 47.1],
        });
    });

    it('leaves out points that fall onto the one before', () => {
        const line: [number, number][] = [
            [9.1, 47.1],
            [9.1000001, 47.1000001],
            [9.2, 47.2],
        ];
        expect(toCliffDto({ id: 'way/1', line }).line).toEqual([
            [9.1, 47.1],
            [9.2, 47.2],
        ]);
    });

    it('keeps the points of a line shorter than the rounding', () => {
        const line: [number, number][] = [
            [9.1, 47.1],
            [9.1000001, 47.1000001],
        ];
        expect(toCliffDto({ id: 'way/1', line }).line).toEqual(line);
    });
});
