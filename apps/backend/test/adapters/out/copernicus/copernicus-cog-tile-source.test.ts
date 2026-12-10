import { describe, expect, it } from 'vitest';
import { copernicusTileName, copernicusTileUrl } from '@/adapters/out/copernicus/copernicus-cog-tile-source';
import { DemTileId } from '@/domain/dem-tile-id';

describe('Copernicus tile naming', () => {
    it('formats northern/eastern tiles', () => {
        expect(copernicusTileName(new DemTileId(47, 9))).toBe('Copernicus_DSM_COG_10_N47_00_E009_00_DEM');
    });

    it('formats southern/western tiles', () => {
        expect(copernicusTileName(new DemTileId(-5, -12))).toBe('Copernicus_DSM_COG_10_S05_00_W012_00_DEM');
    });

    it('builds the S3 object URL', () => {
        expect(copernicusTileUrl('https://example.org/', new DemTileId(47, 9))).toBe(
            'https://example.org/Copernicus_DSM_COG_10_N47_00_E009_00_DEM/Copernicus_DSM_COG_10_N47_00_E009_00_DEM.tif'
        );
    });
});
