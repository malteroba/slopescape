import { describe, expect, it } from 'vitest';
import { HttpCountryBorders } from '@/adapters/out/http/http-country-borders';

describe('HttpCountryBorders', () => {
    it('loads the lines', async () => {
        const borders = new HttpCountryBorders('/borders.json', async () => Response.json({ scale: 10, lines: [[95, 473, 1, -1]] }));
        expect(await borders.load()).toEqual([
            [
                { lon: 9.5, lat: 47.3 },
                { lon: 9.6, lat: 47.2 },
            ],
        ]);
    });

    it('reports failures', async () => {
        const broken = new HttpCountryBorders('/borders.json', async () => new Response('', { status: 404 }));
        await expect(broken.load()).rejects.toThrow('HTTP 404');
    });
});
