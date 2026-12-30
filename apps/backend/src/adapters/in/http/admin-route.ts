import type { FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import type { RefreshMapLayerUseCase } from '@/application/usecases/refresh-map-layer-use-case';
import { type MapLayers, parseMapLayerId } from './map-layers-route';
import { UnauthorizedError } from './problem-mapper';

export interface AdminDependencies {
    /** `ADMIN_API_KEY`, expected in the header `X-API-Key`. */
    apiKey: string;
    refreshMapLayer: RefreshMapLayerUseCase<MapLayers>;
}

/** Endpoints for the operator (ADR-0058); not registered without an API key, so they answer 404. */
export function registerAdminRoutes(app: FastifyInstance, { apiKey, refreshMapLayer }: AdminDependencies): void {
    app.post<{ Params: { id: string; layer: string } }>(
        '/api/v1/ski-areas/:id/layers/:layer/refresh',
        {
            onRequest: async (request, reply) => {
                if (isSameKey(request.headers['x-api-key'], apiKey)) return;
                void reply.header('WWW-Authenticate', 'ApiKey');
                throw new UnauthorizedError('Missing or wrong X-API-Key.');
            },
        },
        async (request, reply) => {
            const layer = parseMapLayerId(request.params.layer);
            // not awaited: Overpass may take minutes, the result is logged
            void refreshMapLayer.execute(request.params.id, layer);
            return reply.status(202).header('Cache-Control', 'no-store').send();
        }
    );
}

/** Compares in constant time; only the length of the key could be found out. */
function isSameKey(given: string | string[] | undefined, expected: string): boolean {
    if (typeof given !== 'string') return false;
    const [a, b] = [Buffer.from(given), Buffer.from(expected)];
    return a.length === b.length && timingSafeEqual(a, b);
}
