import { describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAdminRoutes } from '@/adapters/in/http/admin-route';
import type { MapLayers } from '@/adapters/in/http/map-layers-route';
import { toProblem } from '@/adapters/in/http/problem-mapper';
import { RefreshMapLayerUseCase } from '@/application/usecases/refresh-map-layer-use-case';
import { SkiAreaNotFoundError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { skiArea } from '~/fakes/ski-area-fixtures';

const URL = '/api/v1/ski-areas/osm-relation-1/layers/buildings/refresh';
const headers = { 'x-api-key': 'secret' };

function createApp(): { app: FastifyInstance; refreshed: string[] } {
    const refreshed: string[] = [];
    const getSkiArea = {
        execute: (id: string) => {
            if (id !== 'osm-relation-1') throw new SkiAreaNotFoundError(id);
            return skiArea({ id, name: 'Damüls Mellau' });
        },
    };
    const getMapLayer = {
        execute: (layerId: string): Promise<never> => {
            refreshed.push(layerId);
            // still loading when the route answers
            return new Promise(() => undefined);
        },
    };
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
        const problem = toProblem(error);
        return reply.status(problem.status).send(problem);
    });
    registerAdminRoutes(app, {
        apiKey: 'secret',
        refreshMapLayer: new RefreshMapLayerUseCase<MapLayers>(getSkiArea, getMapLayer, new FakeLogger()),
    });
    return { app, refreshed };
}

describe('POST /api/v1/ski-areas/:id/layers/:layer/refresh (ADR-0058)', () => {
    it('starts the refresh and answers without waiting for it', async () => {
        const { app, refreshed } = createApp();

        const response = await app.inject({ method: 'POST', url: URL, headers });

        expect(response.statusCode).toBe(202);
        expect(refreshed).toEqual(['buildings']);
    });

    it.each([{}, { 'x-api-key': '' }, { 'x-api-key': 'wrong' }, { 'x-api-key': 'Secret' }, { authorization: 'Bearer secret' }])(
        'answers 401 without the right key: %j',
        async (wrong) => {
            const { app, refreshed } = createApp();

            const response = await app.inject({ method: 'POST', url: URL, headers: wrong });

            expect(response.statusCode).toBe(401);
            expect(response.json<{ type: string }>().type).toMatch(/unauthorized$/);
            expect(refreshed).toEqual([]);
        }
    );

    it.each([
        ['/api/v1/ski-areas/osm-relation-1/layers/unknown/refresh', 400],
        ['/api/v1/ski-areas/nope/layers/buildings/refresh', 404],
    ])('answers %s with %i', async (url, status) => {
        const { app, refreshed } = createApp();

        expect((await app.inject({ method: 'POST', url, headers })).statusCode).toBe(status);
        expect(refreshed).toEqual([]);
    });
});
