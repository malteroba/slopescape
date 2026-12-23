import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BASE_MAP_DELIVERIES, type BaseMapDelivery, type BaseMapDto } from '@slopescape/contracts';
import type { GetBaseMapTileUseCase } from '@/application/usecases/get-base-map-tile-use-case';
import { RequestValidationError } from './problem-mapper';

const index = z.coerce.number().int().min(0);
const tileSchema = z.object({ z: index, x: index, y: index });
const querySchema = z.object({ delivery: z.enum(BASE_MAP_DELIVERIES).optional() });

const PATH = '/api/v1/base-map';
/** The extension lets CDNs that cache by file name (Cloudflare) keep the images. */
const TILE_URL = `${PATH}/{z}/{x}/{y}.jpg`;
const CACHE_CONTROL = 'public, max-age=604800';

export interface BaseMapDependencies {
    getTile: GetBaseMapTileUseCase;
    /** The provider's address of an image, with `{z}`, `{x}` and `{y}`. */
    providerUrl: string;
    /** Used unless a request asks for the other one, e.g. to compare them. */
    delivery: BaseMapDelivery;
}

export function registerBaseMapRoute(app: FastifyInstance, { getTile, providerUrl, delivery }: BaseMapDependencies): void {
    app.get(PATH, async (request, reply): Promise<BaseMapDto> => {
        const { delivery: requested = delivery } = parse(querySchema, request.query);
        // a changed setting applies at once
        void reply.header('Cache-Control', 'no-cache');
        return { tileUrl: requested === 'direct' ? providerUrl : TILE_URL };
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
