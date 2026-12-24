import { describe, expect, it } from 'vitest';
import { HttpRenderingStyleRepository } from '@/adapters/out/http/http-rendering-style-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';

const respond =
    (body: string, status = 200): FetchFn =>
    () =>
        Promise.resolve(new Response(body, { status }));

describe('HttpRenderingStyleRepository', () => {
    it('completes a partial style with the defaults and parses colours', async () => {
        const body = JSON.stringify({
            runs: { areaOpacity: 0.5, colors: { difficulty: { blue: '#00FF00' } } },
            lifts: { color: '#ff0000' },
        });
        const style = await new HttpRenderingStyleRepository('/rendering-style.json', respond(body)).load();

        expect(style.runs.areaOpacity).toBe(0.5);
        expect(style.runs.outlineOpacity).toBe(DEFAULT_RENDERING_STYLE.runs.outlineOpacity);
        expect(style.runs.colors.difficulty.blue).toBe(0x00ff00);
        expect(style.runs.colors.difficulty.green).toBe(DEFAULT_RENDERING_STYLE.runs.colors.difficulty.green);
        expect(style.lifts).toEqual({ ...DEFAULT_RENDERING_STYLE.lifts, color: 0xff0000 });
    });

    it('requests the file without a stale cache', async () => {
        let init: RequestInit | undefined;
        const fetchFn: FetchFn = (_input, requestInit) => {
            init = requestInit;
            return Promise.resolve(new Response('{}'));
        };
        await new HttpRenderingStyleRepository('/rendering-style.json', fetchFn).load();
        expect(init?.cache).toBe('no-cache');
    });

    it('falls back to the defaults when there is no file', async () => {
        const style = await new HttpRenderingStyleRepository('/rendering-style.json', respond('', 404)).load();
        expect(style).toEqual(DEFAULT_RENDERING_STYLE);
    });

    it('rejects broken JSON and failed requests', async () => {
        await expect(new HttpRenderingStyleRepository('/s.json', respond('{ nope')).load()).rejects.toThrow('/s.json is not valid JSON');
        await expect(new HttpRenderingStyleRepository('/s.json', respond('', 500)).load()).rejects.toThrow('HTTP 500');
    });

    it('uses the response requested by the page instead of a new request', async () => {
        let requests = 0;
        const fetchFn: FetchFn = () => {
            requests++;
            return Promise.resolve(new Response('{}'));
        };
        const prefetched = Promise.resolve(new Response(JSON.stringify({ lifts: { color: '#ff0000' } })));
        const style = await new HttpRenderingStyleRepository('/rendering-style.json', fetchFn, prefetched).load();

        expect(style.lifts.color).toBe(0xff0000);
        expect(requests).toBe(0);
    });

    it('requests the file again when the request of the page failed', async () => {
        const body = JSON.stringify({ lifts: { color: '#ff0000' } });
        const style = await new HttpRenderingStyleRepository('/rendering-style.json', respond(body), Promise.resolve(null)).load();
        expect(style.lifts.color).toBe(0xff0000);
    });
});
