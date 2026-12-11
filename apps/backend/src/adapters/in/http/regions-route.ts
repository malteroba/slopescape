import type { FastifyInstance } from 'fastify';
import type { RegionDto } from '@slopescape/contracts';
import type { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';

export function registerRegionsRoute(app: FastifyInstance, getRegions: GetRegionsUseCase): void {
    app.get('/api/v1/regions', async (): Promise<RegionDto[]> => {
        const regions = await getRegions.execute();
        return regions.map(({ id, name, bbox }) => ({
            id,
            name,
            bbox: { minLon: bbox.minLon, minLat: bbox.minLat, maxLon: bbox.maxLon, maxLat: bbox.maxLat },
        }));
    });
}
