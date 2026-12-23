import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BaseMapDelivery, BaseMapDto } from '@slopescape/contracts';
import type { GetBaseMapTileUseCase } from '@/application/usecases/get-base-map-tile-use-case';
import { RequestValidationError } from './problem-mapper';

const index = z.coerce.number().int().min(0);
const tileSchema = z.object({ z: index, x: index, y: index });

const PATH = '/api/v1/base-map';
/** The extension lets CDNs that cache by file name (Cloudflare) keep the images. */
const TILE_URL = `${PATH}/{z}/{x}/{y}.jpg`;
const CACHE_CONTROL = 'public, max-age=604800';

export interface BaseMapDependencies {
    getTile: GetBaseMapTileUseCase;
    /** The provider's address of an image, with `{z}`, `{x}` and `{y}`. */
    providerUrl: string;
    delivery: BaseMapDelivery;
}

export function registerBaseMapRoute(app: FastifyInstance, { getTile, providerUrl, delivery }: BaseMapDependencies): void {
    app.get(PATH, async (_request, reply): Promise<BaseMapDto> => {
        // a changed setting applies at once
        void reply.header('Cache-Control', 'no-cache');
        return { tileUrl: delivery === 'direct' ? providerUrl : TILE_URL };
    });

    app.get(`${PATH}/:z/:x/:y.jpg`, async (request, reply) => {
        const { bytes, contentType } = await getTile.execute(parse(tileSchema, request.params));
        return reply.header('Cache-Control', CACHE_CONTROL).type(contentType).send(Buffer.from(bytes));
    });
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new RequestValidationError(z.prettifyError(parsed.error));
    return parsed.data;
}
