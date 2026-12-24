import { describe, expect, it } from 'vitest';
import { GetTerrainUseCase, PROVISIONAL_TTL_MS } from '@/application/usecases/get-terrain-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { ElevationDataUnavailableError, RegionTooLargeError } from '@/domain/errors';
import { RegionLimits } from '@/domain/region-limits';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeElevationSource } from '~/fakes/fake-elevation-source';

const bbox = BoundingBox.create(9.835, 47.255, 9.935, 47.36);

describe('GetTerrainUseCase', () => {
    it('reads the region with the grid spec computed from the source resolution', async () => {
        const source = new FakeElevationSource();
        const useCase = new GetTerrainUseCase([source], new RegionLimits());

        const result = await useCase.execute(bbox, 32);

        expect(source.requests).toEqual([{ bbox, target: { bbox, width: expect.any(Number), height: 32 } }]);
        expect(result).toMatchObject({ source: 'fake', verticalDatum: 'EGM2008', attribution: 'fake data' });
    });

    it('takes the whole region from the first source that covers it (FR-TERRAIN-008)', async () => {
        const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
        const coarse = new FakeElevationSource('coarse');
        const useCase = new GetTerrainUseCase([fine, coarse], new RegionLimits());

        const result = await useCase.execute(bbox, 64);

        expect(result.source).toBe('fine');
        expect(coarse.requests).toHaveLength(0);
        expect(Math.max(fine.requests[0]!.target.width, fine.requests[0]!.target.height)).toBe(64);
    });

    it('falls back to the next source if the finer one does not cover the region, never mixing them', async () => {
        const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
        fine.covers = false;
        const coarse = new FakeElevationSource('coarse');
        const useCase = new GetTerrainUseCase([fine, coarse], new RegionLimits());

        const result = await useCase.execute(bbox, 64);

        expect(result.source).toBe('coarse');
        expect(result.attribution).toBe('coarse data');
        expect(fine.requests).toHaveLength(1);
    });

    it('fails if no source covers the region', async () => {
        const source = new FakeElevationSource();
        source.covers = false;

        await expect(new GetTerrainUseCase([source], new RegionLimits()).execute(bbox)).rejects.toThrow(ElevationDataUnavailableError);
    });

    it('enforces region limits before reading data', async () => {
        const source = new FakeElevationSource();
        const useCase = new GetTerrainUseCase([source], new RegionLimits(10));

        await expect(useCase.execute(bbox)).rejects.toThrow(RegionTooLargeError);
        expect(source.requests).toHaveLength(0);
    });

    describe('cache of finished grids', () => {
        it('serves a repeated request from the cache without reading the source again', async () => {
            const source = new FakeElevationSource();
            const cache = new FakeBlobCache();
            const useCase = new GetTerrainUseCase([source], new RegionLimits(), { cache });

            const first = await useCase.execute(bbox, 32);
            const second = await useCase.execute(bbox, 32);

            expect(source.requests).toHaveLength(1);
            expect(cache.puts).toEqual([
                expect.stringMatching(/^terrain\/v3\/fake\/9\.835000_47\.255000_9\.935000_47\.360000_\d+x32\.f32$/),
            ]);
            expect(second.grid.spec).toEqual(first.grid.spec);
            expect(second.grid.values).toEqual(first.grid.values);
            expect(second.grid.noDataFill).toBe(first.grid.noDataFill);
            expect(second).toMatchObject({ source: 'fake', verticalDatum: 'EGM2008', attribution: 'fake data' });
        });

        it('caches each grid size on its own', async () => {
            const source = new FakeElevationSource();
            const useCase = new GetTerrainUseCase([source], new RegionLimits(), { cache: new FakeBlobCache() });

            await useCase.execute(bbox, 32);
            const larger = await useCase.execute(bbox, 64);

            expect(source.requests).toHaveLength(2);
            expect(larger.grid.spec.height).toBe(64);
        });

        it('serves the cached grid of a coarser source when the finer one did not cover the region', async () => {
            const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
            fine.covers = false;
            const coarse = new FakeElevationSource('coarse');
            const useCase = new GetTerrainUseCase([fine, coarse], new RegionLimits(), { cache: new FakeBlobCache() });

            await useCase.execute(bbox, 64);
            const result = await useCase.execute(bbox, 64);

            expect(result.source).toBe('coarse');
            expect(fine.requests).toHaveLength(1);
            expect(coarse.requests).toHaveLength(1);
        });

        it('reads the source again once the cached grid has expired', async () => {
            const source = new FakeElevationSource();
            const cache = new FakeBlobCache();
            const useCase = new GetTerrainUseCase([source], new RegionLimits(), { cache, cacheTtlMs: 1000 });

            await useCase.execute(bbox, 32);
            cache.nowMs = 1000;
            await useCase.execute(bbox, 32);

            expect(source.requests).toHaveLength(2);
        });

        it('treats a damaged cache entry as missing', async () => {
            const source = new FakeElevationSource();
            const cache = new FakeBlobCache();
            const useCase = new GetTerrainUseCase([source], new RegionLimits(), { cache });
            await useCase.execute(bbox, 32);
            const [key] = cache.puts;
            cache.entries.set(key!, new Uint8Array(12));

            await useCase.execute(bbox, 32);

            expect(source.requests).toHaveLength(2);
        });
    });

    describe('while a source cannot be read (ADR-0045)', () => {
        const DAY_MS = 24 * 60 * 60 * 1000;

        function setup(): { fine: FakeElevationSource; coarse: FakeElevationSource; cache: FakeBlobCache; useCase: GetTerrainUseCase } {
            const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
            const coarse = new FakeElevationSource('coarse');
            const cache = new FakeBlobCache();
            return {
                fine,
                coarse,
                cache,
                useCase: new GetTerrainUseCase([fine, coarse], new RegionLimits(), { cache, cacheTtlMs: DAY_MS }),
            };
        }

        it('serves the next source provisionally and asks the failed one again after a short time', async () => {
            const { fine, coarse, cache, useCase } = setup();
            fine.reachable = false;

            expect(await useCase.execute(bbox, 64)).toMatchObject({ source: 'coarse', provisional: true });
            expect(await useCase.execute(bbox, 64)).toMatchObject({ source: 'coarse', provisional: true });
            expect([fine.requests.length, coarse.requests.length]).toEqual([1, 1]);

            fine.reachable = true;
            cache.nowMs = PROVISIONAL_TTL_MS;
            expect(await useCase.execute(bbox, 64)).toMatchObject({ source: 'fine', provisional: false });
        });

        it('prefers its own expired grid to a coarser source', async () => {
            const { fine, coarse, cache, useCase } = setup();
            await useCase.execute(bbox, 64);
            fine.reachable = false;
            cache.nowMs = DAY_MS;

            expect(await useCase.execute(bbox, 64)).toMatchObject({ source: 'fine', provisional: true });
            expect(coarse.requests).toHaveLength(0);
        });

        it('fails with the error of the last source if none can be read', async () => {
            const { fine, coarse, useCase } = setup();
            fine.reachable = false;
            coarse.reachable = false;

            await expect(useCase.execute(bbox, 64)).rejects.toThrow('coarse unreachable');
        });
    });
});
