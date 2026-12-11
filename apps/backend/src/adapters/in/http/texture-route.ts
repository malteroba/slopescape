import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { TEXTURE_ATTRIBUTIONS_HEADER, TEXTURE_SOURCES_HEADER, TEXTURE_STYLES, encodeAttributionsHeader } from '@slopescape/contracts';
import type { GetTextureUseCase } from '@/application/usecases/get-texture-use-case';
import { RequestValidationError } from './problem-mapper';
import { bboxQuerySchema, toBoundingBox } from './query-schemas';

const textureQuerySchema = z.object({
    bbox: bboxQuerySchema,
    style: z.enum(TEXTURE_STYLES).default('aerial'),
    maxSize: z.coerce.number().int().min(256).max(8192).optional(),
});

export function registerTextureRoute(app: FastifyInstance, getTexture: GetTextureUseCase): void {
    app.get('/api/v1/texture', async (request, reply) => {
        const parsed = textureQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const { image, contentType, sources, attributions } = await getTexture.execute(
            toBoundingBox(parsed.data.bbox),
            parsed.data.style,
            parsed.data.maxSize
        );
        return reply
            .type(contentType)
            .header('Cache-Control', 'public, max-age=86400')
            .header(TEXTURE_SOURCES_HEADER, sources.join(','))
            .header(TEXTURE_ATTRIBUTIONS_HEADER, encodeAttributionsHeader(attributions))
            .send(Buffer.from(image.buffer, image.byteOffset, image.byteLength));
    });
}
