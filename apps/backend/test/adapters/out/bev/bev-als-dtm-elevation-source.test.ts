import { describe, expect, it } from 'vitest';
import { writeArrayBuffer } from 'geotiff';
import { BevAlsDtmElevationSource, bevTileName, chooseLevel } from '@/adapters/out/bev/bev-als-dtm-elevation-source';
import { CogRangeSource } from '@/adapters/out/cog/cog-range-source';
import { BoundingBox } from '@/domain/bounding-box';
import type { GridSpec } from '@/domain/grid-spec';
import { LAEA_EUROPE } from '@/domain/projections/laea-europe';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeRangeServer } from '~/fakes/fake-range-server';

const BASE = 'https://bev.test/ALS/DTM/20250915/';
const TILE = `${BASE}${bevTileName(4_550_000, 2_650_000)}.tif`;
const SIZE = 100; // synthetic tile: 100 × 100 pixels of 500 m covering E4550000 N2650000
const PIXEL_M = 500;
const OBERTAUERN = BoundingBox.create(13.4746, 47.2274, 13.5954, 47.2823);

/** Elevation = 1000 m + metres east of the tile's west edge / 100, so values follow x linearly. */
function syntheticTile(noDataAt?: number): Uint8Array {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => 1000 + ((i % SIZE) + 0.5) * (PIXEL_M / 100));
    if (noDataAt !== undefined) values[noDataAt] = -9999;
    return new Uint8Array(
        writeArrayBuffer(values, {
            width: SIZE,
            height: SIZE,
            ModelPixelScale: [PIXEL_M, PIXEL_M, 0],
            ModelTiepoint: [0, 0, 0, 4_550_000, 2_700_000, 0],
            ProjectedCSTypeGeoKey: 3035,
            GTModelTypeGeoKey: 1,
            GTRasterTypeGeoKey: 1,
            GDAL_NODATA: '-9999',
            SampleFormat: [3],
            BitsPerSample: [32],
        })
    );
}

function setup(tile = syntheticTile()): { server: FakeRangeServer; log: FakeLogger; source: BevAlsDtmElevationSource } {
    const server = new FakeRangeServer();
    server.files.set(TILE, tile);
    const log = new FakeLogger();
    const cog = new CogRangeSource(new FakeBlobCache(), { userAgent: 'test', log, logName: 'bev-als-dtm', fetchFn: server.fn });
    return { server, log, source: new BevAlsDtmElevationSource({ baseUrl: BASE, cog, log }) };
}

const grid = (bbox: BoundingBox, width = 8, height = 6): GridSpec => ({ bbox, width, height });

describe('BEV ALS-DTM naming and overview choice', () => {
    it('names tiles by their south-west corner, north first', () => {
        expect(bevTileName(4_550_000, 2_650_000)).toBe('ALS_DTM_CRS3035RES50000mN2650000E4550000');
    });

    it.each([
        [0.5, 0],
        [1, 0],
        [9, 3],
        [16, 4],
        [1000, 4],
    ])('reads spacing %f m from level %i of 1, 2, 4, 8, 16 m', (spacing, level) => {
        expect(chooseLevel([1, 2, 4, 8, 16], spacing)).toBe(level);
    });
});

describe('BevAlsDtmElevationSource', () => {
    it('reprojects the covering tile onto the geographic target grid', async () => {
        const { source } = setup();
        const target = grid(OBERTAUERN);

        const result = await source.readRegion(OBERTAUERN, target);

        const { x } = LAEA_EUROPE.forward({
            lon: OBERTAUERN.minLon + OBERTAUERN.widthDeg / 16,
            lat: OBERTAUERN.maxLat - OBERTAUERN.heightDeg / 12,
        });
        expect(result?.spec).toEqual(target);
        expect(result!.values[0]).toBeCloseTo(1000 + (x - 4_550_000) / 100, 3);
        expect(source).toMatchObject({ id: 'bev-als-dtm', verticalDatum: 'EVRF2000-AT', nativeResolution: { metres: 1 } });
    });

    it('rejects regions outside Austria without a request', async () => {
        const { server, source } = setup();
        const zurich = BoundingBox.create(8.5, 47.3, 8.6, 47.4);

        await expect(source.readRegion(zurich, grid(zurich))).resolves.toBeUndefined();
        expect(server.requests).toHaveLength(0);
    });

    it('does not cover a region whose samples touch NoData', async () => {
        const { x, y } = LAEA_EUROPE.forward(OBERTAUERN.center());
        const col = Math.floor((x - 4_550_000) / PIXEL_M);
        const row = Math.floor((2_700_000 - y) / PIXEL_M);
        const { source } = setup(syntheticTile(row * SIZE + col));

        await expect(source.readRegion(OBERTAUERN, grid(OBERTAUERN, 40, 30))).resolves.toBeUndefined();
    });

    it('does not cover a region reaching into a missing tile', async () => {
        const { source } = setup();
        // crosses the tile's western border at x = 4 550 000 m (≈ 13.0° E here)
        const bbox = BoundingBox.create(12.95, 47.2, 13.1, 47.3);

        await expect(source.readRegion(bbox, grid(bbox))).resolves.toBeUndefined();
    });

    it('falls back on errors and logs a warning', async () => {
        const { server, log, source } = setup();
        server.status = 503;

        await expect(source.readRegion(OBERTAUERN, grid(OBERTAUERN))).resolves.toBeUndefined();
        expect(log.entries.some((e) => e.level === 'warn' && e.message.includes('bev-als-dtm'))).toBe(true);
    });
});
