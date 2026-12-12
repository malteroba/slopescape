import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { FastifyLogger } from '@/adapters/in/http/fastify-logger';
import { FakeLogger } from '~/fakes/fake-logger';

describe('FastifyLogger', () => {
    it('logs one entry per request with method, URL, status and request id', async () => {
        const log = new FakeLogger();
        const app = Fastify({ loggerInstance: new FastifyLogger(log) });
        app.get('/api/v1/health', async () => ({ status: 'ok' }));

        await app.inject('/api/v1/health?x=1');

        expect(log.entries).toEqual([
            {
                level: 'info',
                message: expect.stringMatching(/^\[http\] GET \/api\/v1\/health\?x=1 → 200 \(\d+ ms\)$/),
                fields: { reqId: 'req-1', method: 'GET', url: '/api/v1/health?x=1', statusCode: 200, durationMs: expect.any(Number) },
            },
        ]);
    });

    it('logs an error with its message as text and its stack as field', async () => {
        const log = new FakeLogger();
        const app = Fastify({ loggerInstance: new FastifyLogger(log) });
        app.get('/fail', async (request) => {
            request.log.error(new Error('boom'));
            return {};
        });

        await app.inject('/fail');

        expect(log.entries[0]).toEqual({
            level: 'error',
            message: '[http] boom',
            fields: { reqId: 'req-1', err: { name: 'Error', message: 'boom', stack: expect.stringContaining('boom') } },
        });
    });

    it('maps pino-style calls and levels to the log', () => {
        const log = new FakeLogger();
        const fastifyLog = new FastifyLogger(log);

        fastifyLog.info({ port: 3000 }, 'Server listening');
        fastifyLog.fatal('down');
        fastifyLog.trace('details');

        expect(log.entries).toEqual([
            { level: 'info', message: '[http] Server listening', fields: { port: 3000 } },
            { level: 'error', message: '[http] down', fields: {} },
            { level: 'debug', message: '[http] details', fields: {} },
        ]);
    });
});
