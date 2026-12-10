import { describe, expect, it } from 'vitest';
import { deriveSkiAreaId } from '@/domain/ski-area-id';

describe('deriveSkiAreaId', () => {
    it('prefers OSM relations, then ways, then Skimap.org', () => {
        expect(
            deriveSkiAreaId([
                { type: 'skimap.org', id: '2700' },
                { type: 'openstreetmap', id: 'way/5' },
                { type: 'openstreetmap', id: 'relation/6940815' },
            ])
        ).toBe('osm-relation-6940815');
        expect(
            deriveSkiAreaId([
                { type: 'skimap.org', id: '2700' },
                { type: 'openstreetmap', id: 'way/5' },
            ])
        ).toBe('osm-way-5');
        expect(deriveSkiAreaId([{ type: 'skimap.org', id: '2700' }])).toBe('skimap-2700');
    });

    it('takes the smallest number independent of order', () => {
        const id = deriveSkiAreaId([
            { type: 'openstreetmap', id: 'relation/900' },
            { type: 'openstreetmap', id: 'relation/12345678901234567890' },
            { type: 'openstreetmap', id: 'relation/80' },
        ]);
        expect(id).toBe('osm-relation-80');
    });

    it('returns undefined without usable sources', () => {
        expect(deriveSkiAreaId([])).toBeUndefined();
        expect(
            deriveSkiAreaId([
                { type: 'openstreetmap', id: 'node/1' },
                { type: 'skimap.org', id: 'abc' },
            ])
        ).toBeUndefined();
    });
});
