import { describe, expect, it } from 'vitest';
import { GetTextureUseCase, type TextureComposition } from '@/application/usecases/get-texture-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { RegionTooLargeError, TextureUnavailableError } from '@/domain/errors';
import { RegionLimits } from '@/domain/region-limits';
import { tileBounds } from '@/domain/web-mercator';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeImageEncoder } from '~/fakes/fake-image-encoder';
import { FakeMapTileSource } from '~/fakes/fake-map-tile-source';

const DAMUELS = BoundingBox.create(9.835, 47.255, 9.935, 47.36);
const AUSTRIA = BoundingBox.create(9.53, 46.37, 17.17, 49.02);

interface Sources {
    ortho: FakeMapTileSource;
    sentinel: FakeMapTileSource;
    pistes: FakeMapTileSource;
}

interface Setup extends Sources {
    useCase: GetTextureUseCase;
    encoder: FakeImageEncoder;
    cache: FakeBlobCache;
}

const setup = (compose?: (s: Sources) => Record<string, TextureComposition>): Setup => {
    const ortho = new FakeMapTileSource('ortho', [0, 255, 0, 255], AUSTRIA, 19);
    const sentinel = new FakeMapTileSource('sentinel', [0, 0, 255, 255], undefined, 15);
    const pistes = new FakeMapTileSource('pistes', [255, 0, 0, 255], undefined, 18, '© pistes');
    const encoder = new FakeImageEncoder();
    const cache = new FakeBlobCache();
    const compositions = compose?.({ ortho, sentinel, pistes }) ?? {
        'aerial': { base: [ortho, sentinel], overlays: [] },
        'aerial-overlay': { base: [ortho, sentinel], overlays: [pistes] },
    };
    const useCase = new GetTextureUseCase(compositions, encoder, cache, new RegionLimits(), { maxTextureSize: 512 });
    return { useCase, ortho, sentinel, pistes, encoder, cache };
};

const colours = (encoder: FakeImageEncoder): Set<string> => {
    const result = new Set<string>();
    const data = encoder.images[0]!.data;
    for (let i = 0; i < data.length; i += 4) result.add(data.subarray(i, i + 4).join(','));
    return result;
};

/** Both sources visible, blended only where they meet, nothing left transparent. */
const expectOpaqueMixOfGreenAndBlue = (found: Set<string>): void => {
    expect(found).toContain('0,255,0,255');
    expect(found).toContain('0,0,255,255');
    expect([...found].every((c) => /^0,\d+,\d+,255$/.test(c))).toBe(true);
};

const firstPixel = (encoder: FakeImageEncoder): number[] => [...encoder.images[0]!.data.subarray(0, 4)];

describe('GetTextureUseCase', () => {
    it('renders the preferred base source at a size that fits maxSize', async () => {
        const { useCase, encoder, sentinel } = setup();

        const result = await useCase.execute(DAMUELS, 'aerial');

        expect(result.sources).toEqual(['ortho']);
        expect(result.attributions).toEqual({ onMap: ['© ortho'], about: [] });
        expect(result.contentType).toBe('image/x-rgba');
        const image = encoder.images[0]!;
        expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(512);
        expect(Math.max(image.width, image.height)).toBeGreaterThan(256);
        expect(firstPixel(encoder)).toEqual([0, 255, 0, 255]);
        expect(sentinel.requests).toHaveLength(0);
    });

    it('honours a smaller requested maxSize but never exceeds the configured limit', async () => {
        const { useCase, encoder } = setup();

        await useCase.execute(DAMUELS, 'aerial', 256);
        await useCase.execute(BoundingBox.create(9.835, 47.255, 9.936, 47.36), 'aerial', 100_000);

        expect(Math.max(encoder.images[0]!.width, encoder.images[0]!.height)).toBeLessThanOrEqual(256);
        expect(Math.max(encoder.images[1]!.width, encoder.images[1]!.height)).toBeLessThanOrEqual(512);
    });

    it('skips base sources whose coverage does not contain the region', async () => {
        const { useCase, ortho } = setup();

        const result = await useCase.execute(BoundingBox.create(9.25, 47.05, 9.3, 47.1), 'aerial');

        expect(result.sources).toEqual(['sentinel']);
        expect(ortho.requests).toHaveLength(0);
    });

    it('fills tiles without imagery from the next base source and requests only those', async () => {
        const { useCase, encoder, ortho, sentinel } = setup();
        let first = true;
        ortho.hasTile = (): boolean => {
            const result = !first;
            first = false;
            return result;
        };

        const result = await useCase.execute(DAMUELS, 'aerial');

        expect(result.sources).toEqual(['ortho', 'sentinel']);
        expect(result.attributions).toEqual({ onMap: ['© ortho', '© sentinel'], about: [] });
        expectOpaqueMixOfGreenAndBlue(colours(encoder));
        expect(sentinel.requests.length).toBeGreaterThan(0);
        expect(sentinel.requests.length).toBeLessThan(ortho.requests.length);
    });

    it('combines sources on a coverage border: each source only for tiles in its coverage', async () => {
        const { useCase, encoder, ortho, sentinel } = setup();
        const border = BoundingBox.create(9.45, 47.2, 9.6, 47.3);

        const result = await useCase.execute(border, 'aerial');

        expect(result.sources).toEqual(['ortho', 'sentinel']);
        expect(ortho.requests.every((tile) => tileBounds(tile).maxLon > AUSTRIA.minLon)).toBe(true);
        expect(sentinel.requests.length).toBeGreaterThan(0);
        expect(sentinel.requests.every((tile) => tileBounds(tile).minLon < AUSTRIA.minLon)).toBe(true);
        expectOpaqueMixOfGreenAndBlue(colours(encoder));
    });

    it('draws overlays on top and tolerates missing overlay tiles', async () => {
        const { useCase, encoder, pistes } = setup();
        pistes.hasTile = (tile): boolean => tile.x % 2 === 0;

        const result = await useCase.execute(DAMUELS, 'aerial-overlay');

        expect(result.sources).toEqual(['ortho', 'pistes']);
        expect(result.attributions).toEqual({ onMap: ['© ortho', '© pistes'], about: [] });
        const found = colours(encoder);
        expect(found).toContain('255,0,0,255');
        expect(found).toContain('0,255,0,255');
        expect([...found].every((c) => c.endsWith(',0,255'))).toBe(true);
    });

    it('requests overlay tiles at most at the overlay max zoom', async () => {
        const overlay = new FakeMapTileSource('coarse', [0, 0, 0, 255], undefined, 8);
        const { useCase, ortho } = setup(({ ortho }) => ({ coarse: { base: [ortho], overlays: [overlay] } }));

        await useCase.execute(DAMUELS, 'coarse');

        expect(ortho.requests[0]!.z).toBeGreaterThan(8);
        expect(overlay.requests.length).toBeGreaterThan(0);
        expect(overlay.requests.every((tile) => tile.z === 8)).toBe(true);
    });

    it('renders once for identical requests at the same time', async () => {
        const { useCase, encoder } = setup();

        const [first, second] = await Promise.all([useCase.execute(DAMUELS, 'aerial'), useCase.execute(DAMUELS, 'aerial')]);

        expect(encoder.images).toHaveLength(1);
        expect(second).toEqual(first);
    });

    it('tries again after a failure', async () => {
        const { useCase, ortho } = setup();
        ortho.prefetching = Promise.reject(new TextureUnavailableError('down'));
        await expect(useCase.execute(DAMUELS, 'aerial')).rejects.toThrow('down');
        ortho.prefetching = Promise.resolve();

        await expect(useCase.execute(DAMUELS, 'aerial')).resolves.toMatchObject({ sources: ['ortho'] });
    });

    it('draws one texture at a time, but does not wait for the downloads of another', async () => {
        const { useCase, ortho, sentinel } = setup(({ ortho, sentinel }) => ({
            slow: { base: [ortho], overlays: [] },
            quick: { base: [sentinel], overlays: [] },
        }));
        let finishDownload = (): void => undefined;
        ortho.prefetching = new Promise((resolve) => (finishDownload = resolve));
        const reading = new Set<string>();
        let most = 0;
        for (const source of [ortho, sentinel]) {
            const readTile = source.readTile.bind(source);
            source.readTile = async (tile): ReturnType<typeof readTile> => {
                reading.add(source.sourceId);
                most = Math.max(most, reading.size);
                await new Promise((resolve) => setTimeout(resolve, 5));
                reading.delete(source.sourceId);
                return readTile(tile);
            };
        }

        const slow = useCase.execute(DAMUELS, 'slow');
        await useCase.execute(DAMUELS, 'quick');
        finishDownload();
        await Promise.all([slow, useCase.execute(DAMUELS, 'quick', 256), useCase.execute(DAMUELS, 'slow', 256)]);

        expect(most).toBe(1);
    });

    it('serves repeated requests from the cache', async () => {
        const { useCase, ortho, cache } = setup();

        const first = await useCase.execute(DAMUELS, 'aerial');
        const requests = ortho.requests.length;
        const second = await useCase.execute(DAMUELS, 'aerial');

        expect(ortho.requests).toHaveLength(requests);
        expect(second).toEqual(first);
        expect(cache.puts).toEqual([
            'textures/ortho__sentinel/9.835000_47.255000_9.935000_47.360000_512.rgba',
            'textures/ortho__sentinel/9.835000_47.255000_9.935000_47.360000_512.rgba.json',
        ]);
    });

    it('separates attributions for the About dialog, with the note, in their current wording for cached textures (FR-ATTR-001)', async () => {
        const { useCase, ortho, sentinel, encoder, cache } = setup();
        await useCase.execute(DAMUELS, 'aerial');
        const renamed = new FakeMapTileSource('ortho', [0, 255, 0, 255], AUSTRIA, 19, '© corrected', false);
        const later = new GetTextureUseCase(
            { aerial: { base: [renamed, sentinel], overlays: [], note: 'changed' } },
            encoder,
            cache,
            new RegionLimits(),
            { maxTextureSize: 512 }
        );
        const requests = ortho.requests.length;

        const result = await later.execute(DAMUELS, 'aerial');

        expect(result.attributions).toEqual({ onMap: [], about: ['© corrected', 'changed'] });
        expect(renamed.requests).toHaveLength(0);
        expect(ortho.requests).toHaveLength(requests);
    });

    it('rejects unknown styles, oversized regions and regions without any source', async () => {
        const { useCase, ortho, sentinel } = setup();
        ortho.hasTile = (): boolean => false;
        sentinel.hasTile = (): boolean => false;

        await expect(useCase.execute(DAMUELS, 'nope')).rejects.toThrow(TextureUnavailableError);
        await expect(useCase.execute(BoundingBox.create(9, 47, 11, 49), 'aerial')).rejects.toThrow(RegionTooLargeError);
        await expect(useCase.execute(DAMUELS, 'aerial')).rejects.toThrow(TextureUnavailableError);
    });
});
