import { describe, expect, it } from 'vitest';
import { PROBLEM_CONTENT_TYPE, TEXTURE_ATTRIBUTIONS_HEADER, TEXTURE_SOURCES_HEADER, encodeAttributionsHeader } from '@slopescape/contracts';
import type { FetchFn } from '@/adapters/out/http/http-support';
import { HttpTextureRepository } from '@/adapters/out/http/http-texture-repository';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('HttpTextureRepository', () => {
    it('requests the texture endpoint and returns image, sources and attributions', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = async (url) => {
            urls.push(url);
            return new Response(new Uint8Array([1, 2, 3]), {
                headers: {
                    'content-type': 'image/webp',
                    [TEXTURE_SOURCES_HEADER]: 'basemap-ortho,opensnowmap',
                    [TEXTURE_ATTRIBUTIONS_HEADER]: encodeAttributionsHeader(['© basemap.at', 'Pistes: © OpenSnowMap.org']),
                },
            });
        };

        const texture = await new HttpTextureRepository('http://api.test', fetchFn).load(bbox, 'aerial-pistes', 2048);

        expect(urls).toEqual(['http://api.test/api/v1/texture?bbox=9.835%2C47.255%2C9.935%2C47.36&style=aerial-pistes&maxSize=2048']);
        expect(texture.image.size).toBe(3);
        expect(texture.sources).toEqual(['basemap-ortho', 'opensnowmap']);
        expect(texture.attributions).toEqual(['© basemap.at', 'Pistes: © OpenSnowMap.org']);
    });

    it('turns problem responses into errors', async () => {
        const fetchFn: FetchFn = async () =>
            new Response(JSON.stringify({ type: 'x', title: 'Texture unavailable', status: 502 }), {
                status: 502,
                headers: { 'content-type': PROBLEM_CONTENT_TYPE },
            });

        await expect(new HttpTextureRepository('', fetchFn).load(bbox, 'aerial')).rejects.toThrow('Texture unavailable');
    });
});
