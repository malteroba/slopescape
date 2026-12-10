import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { PROBLEM_CONTENT_TYPE } from '@skimap/contracts';
import type { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import type { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import type { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { registerAttributionsRoute } from './attributions-route';
import { toProblem } from './problem-mapper';
import { registerRegionsRoute } from './regions-route';
import { registerTerrainRoute } from './terrain-route';

export interface ServerDependencies {
    getTerrain: GetTerrainUseCase;
    getRegions: GetRegionsUseCase;
    getAttributions: GetAttributionsUseCase;
}

export function buildServer(deps: ServerDependencies, options: FastifyServerOptions = {}): FastifyInstance {
    const app = Fastify(options);

    app.setErrorHandler((error, request, reply) => {
        const problem = toProblem(error);
        if (problem.status >= 500) {
            request.log.error(error);
        }
        return reply.status(problem.status).type(PROBLEM_CONTENT_TYPE).send(problem);
    });

    app.get('/api/v1/health', async () => ({ status: 'ok' }));
    registerTerrainRoute(app, deps.getTerrain);
    registerRegionsRoute(app, deps.getRegions);
    registerAttributionsRoute(app, deps.getAttributions);

    return app;
}
