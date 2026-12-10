import { describe, expect, it } from 'vitest';
import { TerrainFormatError, type TerrainHeaderDto, decodeTerrain, encodeTerrain } from '../src/terrain';

const header = (width: number, height: number): TerrainHeaderDto => ({
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    width,
    height,
    sampleLocation: 'cell-center',
    minElevation: 1000,
    maxElevation: 2000,
    verticalDatum: 'EGM2008',
    noDataFill: 'zero',
    source: 'test',
    attribution: 'test',
});

describe('terrain codec', () => {
    it('round-trips header and values', () => {
        const values = new Float32Array([1000, 1250.5, 1500, 2000, 1750.25, 1100]);
        const decoded = decodeTerrain(encodeTerrain(header(3, 2), values));

        expect(decoded.header).toEqual(header(3, 2));
        expect(Array.from(decoded.values)).toEqual(Array.from(values));
    });

    it('aligns the data section to 4 bytes', () => {
        const buffer = encodeTerrain(header(1, 1), new Float32Array([42]));
        const jsonLength = new DataView(buffer).getUint32(8, true);
        const dataOffset = buffer.byteLength - 4;

        expect(dataOffset % 4).toBe(0);
        expect(dataOffset).toBeGreaterThanOrEqual(12 + jsonLength);
    });

    it('rejects a mismatching value count', () => {
        expect(() => encodeTerrain(header(2, 2), new Float32Array(3))).toThrow(TerrainFormatError);
    });

    it('rejects an invalid magic', () => {
        const buffer = encodeTerrain(header(1, 1), new Float32Array([1]));
        new DataView(buffer).setUint8(0, 0x58);

        expect(() => decodeTerrain(buffer)).toThrow(/magic/);
    });

    it('rejects unknown versions', () => {
        const buffer = encodeTerrain(header(1, 1), new Float32Array([1]));
        new DataView(buffer).setUint16(4, 2, true);

        expect(() => decodeTerrain(buffer)).toThrow(/version 2/);
    });

    it('rejects truncated buffers', () => {
        const buffer = encodeTerrain(header(2, 2), new Float32Array(4));

        expect(() => decodeTerrain(buffer.slice(0, buffer.byteLength - 4))).toThrow(/truncated/);
    });
});
