import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SkiAreaSearchResultDto, SkiAreaSummaryDto } from '@skimap/contracts';
import type { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import type { SkiArea } from '@/domain/ski-area';
import { RequestValidationError } from './problem-mapper';

const searchQuerySchema = z.object({
    q: z.string().trim().min(2).max(100),
    limit: z.coerce.number().int().min(1).max(50).default(10),
});

export function toSkiAreaSummaryDto(area: SkiArea): SkiAreaSummaryDto {
    const { region } = area;
    return {
        id: area.id,
        name: area.name,
        countryCode: area.countryCode,
        country: area.countryName,
        ...(area.regionName && { region: area.regionName }),
        ...(area.locality && { locality: area.locality }),
        activities: [...area.activities],
        bbox: { minLon: region.minLon, minLat: region.minLat, maxLon: region.maxLon, maxLat: region.maxLat },
        isExcerpt: area.isExcerpt,
    };
}

export function registerSkiAreasRoute(app: FastifyInstance, searchSkiAreas: SearchSkiAreasUseCase): void {
    app.get('/api/v1/ski-areas', async (request, reply): Promise<SkiAreaSearchResultDto> => {
        const parsed = searchQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const result = searchSkiAreas.execute(parsed.data.q, parsed.data.limit);
        void reply.header('Cache-Control', 'public, max-age=3600');
        return { items: result.items.map(toSkiAreaSummaryDto), catalogVersion: result.catalogVersion };
    });
}
