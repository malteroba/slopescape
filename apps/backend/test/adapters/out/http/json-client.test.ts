import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { z } from 'zod';
import { JsonClient } from '@/adapters/out/http/json-client';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import { FakeLogger } from '~/fakes/fake-logger';

describe('JsonClient', () => {
    it.each([
        [1, 1],
        [undefined, 3],
    ])('with a limit of %s sends %i of three requests at the same time, until the body is read', async (limit, expected) => {
        let running = 0;
        let most = 0;
        const fetchFn = (): Promise<Response> => {
            most = Math.max(most, ++running);
            return Promise.resolve(Response.json(1));
        };
        const decode = async (response: Response): Promise<unknown> => {
            const body: unknown = await response.json();
            running--;
            return body;
        };
        const client = new JsonClient('test', {
            userAgent: 'test',
            log: new FakeLogger(),
            fetchFn,
            ...(limit !== undefined && { limiter: new ConcurrencyLimiter(limit) }),
        });

        const answers = await Promise.all(['a', 'b', 'c'].map((url) => client.read(`https://x.example/${url}`, z.number(), decode)));

        expect(answers).toEqual([1, 1, 1]);
        expect(most).toBe(expected);
    });

    describe('readEnd', () => {
        const readEnd = async (response: Response): Promise<{ result: unknown; headers: unknown }> => {
            let headers: unknown;
            const fetchFn = (_url: string, init?: RequestInit): Promise<Response> => {
                headers = init?.headers;
                return Promise.resolve(response);
            };
            const client = new JsonClient('test', { userAgent: 'test', log: new FakeLogger(), fetchFn, retry: { attempts: 1 } });
            return { result: await client.readEnd('https://x.example/a', 7), headers };
        };
        const part = (range: string): ResponseInit => ({ status: 206, headers: { 'Content-Range': range } });

        it('asks for the last bytes and leaves out the line that is cut', async () => {
            expect(await readEnd(new Response('i\ndrei\n', part('bytes 3-9/10')))).toEqual({
                result: { text: 'drei\n', isWhole: false },
                headers: { 'Range': 'bytes=-7', 'User-Agent': 'test' },
            });
        });

        it.each([part('bytes 0-4/5'), { status: 200 }])('gives a short file as a whole (%o)', async (init) => {
            expect((await readEnd(new Response('a\nb', init))).result).toEqual({ text: 'a\nb', isWhole: true });
        });
    });

    describe('readLines', () => {
        const bytes = new TextEncoder().encode('Bärentälli\nzwei\ndrei');
        /** The text in parts of 2 bytes, which also cuts letters of two bytes. */
        const inParts = (): Response =>
            new Response(
                new ReadableStream<Uint8Array>({
                    start(controller): void {
                        for (let i = 0; i < bytes.length; i += 2) controller.enqueue(bytes.slice(i, i + 2));
                        controller.close();
                    },
                })
            );
        const clientOf = (fetchFn: () => Promise<Response>): JsonClient =>
            new JsonClient('test', {
                userAgent: 'test',
                log: new FakeLogger(),
                fetchFn,
                retry: { attempts: 1 },
                limiter: new ConcurrencyLimiter(1),
            });

        it('gives whole lines, also the last one without a line break', async () => {
            const lines: string[] = [];
            for await (const part of clientOf(() => Promise.resolve(inParts())).readLines('https://x.example/a')) lines.push(...part);
            expect(lines).toEqual(['Bärentälli', 'zwei', 'drei']);
        });

        it.each([{}, { 'Content-Encoding': 'gzip' }])('unpacks a compressed file unless `fetch` did (%o)', async (headers) => {
            const content = 'Content-Encoding' in headers ? bytes : new Uint8Array(gzipSync(bytes));
            const client = clientOf(() => Promise.resolve(new Response(content, { headers })));
            const lines: string[] = [];
            for await (const part of client.readLines('https://x.example/a.gz', { gzipped: true })) lines.push(...part);
            expect(lines).toEqual(['Bärentälli', 'zwei', 'drei']);
        });

        it('lets the next request start after the last line, or once the reader stops', async () => {
            let requests = 0;
            const client = clientOf(() => {
                requests++;
                return Promise.resolve(requests === 1 ? inParts() : Response.json(1));
            });
            const lines = client.readLines('https://x.example/a');
            await lines.next();
            const next = client.read('https://x.example/b', z.number());
            await new Promise((resolve) => setImmediate(resolve));
            expect(requests).toBe(1);

            await lines.return(undefined);
            expect(await next).toBe(1);
        });

        it('fails on an error status and frees the slot', async () => {
            let requests = 0;
            const client = clientOf(() => Promise.resolve(++requests === 1 ? new Response('', { status: 404 }) : Response.json(1)));
            await expect(client.readLines('https://x.example/a').next()).rejects.toThrow('404');
            expect(await client.read('https://x.example/b', z.number())).toBe(1);
        });
    });
});
