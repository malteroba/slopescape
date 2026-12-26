import { describe, expect, it } from 'vitest';
import { TERRAIN_HEIGHT_STEP, TerrainFormatError, type TerrainMetadata, decodeTerrain, encodeTerrain } from '../src/terrain';

const header = (width: number, height: number): TerrainMetadata => ({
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
    it('round-trips header and heights to half a height step', () => {
        const values = new Float32Array([1000, 1250.52, 1500.07, 2000, 1750.25, 1100]);
        const decoded = decodeTerrain(encodeTerrain(header(3, 2), values));

        expect(decoded.header).toEqual({ ...header(3, 2), heightStep: TERRAIN_HEIGHT_STEP });
        expect(decoded.values).toHaveLength(6);
        decoded.values.forEach((value, i) => expect(Math.abs(value - values[i]!)).toBeLessThan(TERRAIN_HEIGHT_STEP / 2 + 0.001));
    });

    it('round-trips the largest height differences between neighbours', () => {
        const heights = [0, 6553.5, 0, 6553.5, 0, 6553.5, 6553.5, 6553.5, 0];
        const { values } = decodeTerrain(encodeTerrain({ ...header(3, 3), minElevation: 0 }, new Float32Array(heights)));

        expect(Array.from(values)).toEqual(heights);
    });

    it('stores an even slope as zeros, so that it compresses well', () => {
        const slope = Float32Array.from({ length: 100 }, (_, i) => 1000 + (i % 10) * 3 + Math.floor(i / 10) * 5);
        const data = new Uint8Array(encodeTerrain(header(10, 10), slope)).slice(-200);

        // all but the first row and column
        expect(data.filter((byte) => byte !== 0)).toHaveLength(18);
    });

    it.each([999, 1000 + 6553.6, Number.NaN])('rejects the height %d outside the range of the format', (value) => {
        expect(() => encodeTerrain(header(1, 1), new Float32Array([value]))).toThrow(TerrainFormatError);
    });

    it('rejects a mismatching value count', () => {
        expect(() => encodeTerrain(header(2, 2), new Float32Array(3))).toThrow(TerrainFormatError);
    });

    it('rejects an invalid magic', () => {
        const buffer = encodeTerrain(header(1, 1), new Float32Array([1000]));
        new DataView(buffer).setUint8(0, 0x58);

        expect(() => decodeTerrain(buffer)).toThrow(/magic/);
    });

    it('rejects unknown versions', () => {
        const buffer = encodeTerrain(header(1, 1), new Float32Array([1000]));
        new DataView(buffer).setUint16(4, 1, true);

        expect(() => decodeTerrain(buffer)).toThrow(/version 1/);
    });

    it('rejects truncated buffers', () => {
        const buffer = encodeTerrain(header(2, 2), new Float32Array(4).fill(1000));

        expect(() => decodeTerrain(buffer.slice(0, buffer.byteLength - 1))).toThrow(/truncated/);
    });
});
