import { describe, expect, it } from 'vitest';
import { mapTileKey } from '@/domain/map-tile-id';

describe('mapTileKey', () => {
    it('is the path of the tile in the XYZ scheme', () => {
        expect(mapTileKey({ z: 15, x: 1, y: 2 })).toBe('15/1/2');
    });
});
