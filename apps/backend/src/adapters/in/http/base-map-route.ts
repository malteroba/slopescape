import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { GetBaseMapTileUseCase } from '@/application/usecases/get-base-map-tile-use-case';
import { RequestValidationError } from './problem-mapper';

const index = z.coerce.number().int().min(0);
const paramsSchema = z.object({ z: index, x: index, y: index });

const CACHE_CONTROL = 'public, max-age=604800';

export function registerBaseMapRoute(app: FastifyInstance, getBaseMapTile: GetBaseMapTileUseCase): void {
    app.get('/api/v1/base-map/:z/:x/:y', async (request, reply) => {
        const parsed = paramsSchema.safeParse(request.params);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const { bytes, contentType } = await getBaseMapTile.execute(parsed.data);
        return reply.header('Cache-Control', CACHE_CONTROL).type(contentType).send(Buffer.from(bytes));
    });
}
