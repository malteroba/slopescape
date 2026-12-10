import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { TERRAIN_CONTENT_TYPE, type TerrainHeaderDto, encodeTerrain } from '@skimap/contracts';
import type { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { RequestValidationError } from './problem-mapper';

const terrainQuerySchema = z.object({
    bbox: z
        .string()
        .transform((s) => s.split(',').map(Number))
        .pipe(z.tuple([z.number(), z.number(), z.number(), z.number()])),
    maxSize: z.coerce.number().int().min(16).max(1024).optional(),
});

export function registerTerrainRoute(app: FastifyInstance, getTerrain: GetTerrainUseCase): void {
    app.get('/api/v1/terrain', async (request, reply) => {
        const parsed = terrainQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const [minLon, minLat, maxLon, maxLat] = parsed.data.bbox;
        const bbox = BoundingBox.create(minLon, minLat, maxLon, maxLat);
        const { grid, source, attribution } = await getTerrain.getTerrain(bbox, parsed.data.maxSize);

        const header: TerrainHeaderDto = {
            bbox: { minLon: bbox.minLon, minLat: bbox.minLat, maxLon: bbox.maxLon, maxLat: bbox.maxLat },
            width: grid.spec.width,
            height: grid.spec.height,
            sampleLocation: 'cell-center',
            minElevation: grid.minElevation,
            maxElevation: grid.maxElevation,
            verticalDatum: 'EGM2008',
            noDataFill: grid.noDataFill,
            source,
            attribution,
        };
        return reply
            .type(TERRAIN_CONTENT_TYPE)
            .header('Cache-Control', 'public, max-age=86400')
            .send(Buffer.from(encodeTerrain(header, grid.values)));
    });
}
