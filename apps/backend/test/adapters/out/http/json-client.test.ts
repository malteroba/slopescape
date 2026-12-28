import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConcurrencyLimiter } from '@/adapters/out/http/concurrency-limiter';
import { JsonClient } from '@/adapters/out/http/json-client';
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
});
