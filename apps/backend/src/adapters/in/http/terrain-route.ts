import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { TERRAIN_CONTENT_TYPE, type TerrainMetadata, encodeTerrain } from '@slopescape/contracts';
import { type GetTerrainUseCase, PROVISIONAL_TTL_MS } from '@/application/usecases/get-terrain-use-case';
import { RequestValidationError } from './problem-mapper';
import { bboxQuerySchema, toBoundingBox } from './query-schemas';

const terrainQuerySchema = z.object({
    bbox: bboxQuerySchema,
    maxSize: z.coerce.number().int().min(16).max(1024).optional(),
});

export function registerTerrainRoute(app: FastifyInstance, getTerrain: GetTerrainUseCase): void {
    app.get('/api/v1/terrain', async (request, reply) => {
        const parsed = terrainQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const bbox = toBoundingBox(parsed.data.bbox);
        const { grid, source, verticalDatum, attribution, provisional } = await getTerrain.execute(bbox, parsed.data.maxSize);

        const metadata: TerrainMetadata = {
            bbox: { minLon: bbox.minLon, minLat: bbox.minLat, maxLon: bbox.maxLon, maxLat: bbox.maxLat },
            width: grid.spec.width,
            height: grid.spec.height,
            sampleLocation: 'cell-center',
            minElevation: grid.minElevation,
            maxElevation: grid.maxElevation,
            verticalDatum,
            noDataFill: grid.noDataFill,
            source,
            attribution,
        };
        return reply
            .type(TERRAIN_CONTENT_TYPE)
            .header('Cache-Control', `public, max-age=${provisional ? PROVISIONAL_TTL_MS / 1000 : 86_400}`)
            .send(Buffer.from(encodeTerrain(metadata, grid.values)));
    });
}
