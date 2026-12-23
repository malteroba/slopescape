import { describe, expect, it } from 'vitest';
import { HttpBaseMap } from '@/adapters/out/http/http-base-map';

describe('HttpBaseMap', () => {
    const urls: string[] = [];
    const answering = (tileUrl: string): HttpBaseMap =>
        new HttpBaseMap('http://api.test', async (url) => {
            urls.push(url);
            return Response.json({ tileUrl });
        });

    it('completes addresses on the server and keeps those of the provider', async () => {
        expect(await answering('/api/v1/base-map/{z}/{x}/{y}.jpg').tileUrl(null)).toBe('http://api.test/api/v1/base-map/{z}/{x}/{y}.jpg');
        expect(await answering('https://tiles.example/{z}/{y}/{x}.jpg').tileUrl('direct')).toBe('https://tiles.example/{z}/{y}/{x}.jpg');
        expect(urls).toEqual(['http://api.test/api/v1/base-map', 'http://api.test/api/v1/base-map?delivery=direct']);
    });

    it('reports failures', async () => {
        const broken = new HttpBaseMap('', async () => new Response('', { status: 500 }));
        await expect(broken.tileUrl(null)).rejects.toThrow('HTTP 500');
    });
});
