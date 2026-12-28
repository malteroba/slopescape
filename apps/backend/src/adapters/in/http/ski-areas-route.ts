import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
    SkiAreaListDto,
    SkiAreaListItemDto,
    SkiAreaSearchResultDto,
    SkiAreaSummaryDto,
    SkiFeatureCollectionDto,
    SkiLineGeometryDto,
} from '@slopescape/contracts';
import type { SnowRatings } from '@/application/services/snow-ratings';
import type { GetSkiAreaFeaturesUseCase, SkiAreaFeaturesResult } from '@/application/usecases/get-ski-area-features-use-case';
import type { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import type { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import type { ListSnowDepthsUseCase } from '@/application/usecases/list-snow-depths-use-case';
import type { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import type { SkiArea } from '@/domain/ski-area';
import { type Polyline, polylineCoordinates } from '@/domain/ski-feature';
import type { SnowDepths } from '@/domain/snow-depth';
import type { SnowReliability } from '@/domain/snow-reliability';
import { RequestValidationError } from './problem-mapper';
import { toSnowDepthsDto } from './snow-measurement-dto';
import { toSnowReliabilityDto } from './snow-reliability-dto';

const searchQuerySchema = z.object({
    q: z.string().trim().min(2).max(100),
    limit: z.coerce.number().int().min(1).max(50).default(10),
});

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });

/** About 10 m: enough for a pin, and it keeps the list small. */
const LOCATION_DECIMALS = 4;

/** Whole metres; the unrounded lengths of the catalog compress badly and made up a quarter of the list. */
const RUN_LENGTH_DECIMALS = 3;

const CACHE_CONTROL = 'public, max-age=3600';
/** Shortly after the start, while the snow reliability is still being calculated. */
const UNRATED_CACHE_CONTROL = 'no-cache';

function toSkiAreaSummaryDto(area: SkiArea, snowReliability: SnowReliability | undefined): SkiAreaSummaryDto {
    const { region } = area;
    return {
        id: area.id,
        name: area.name,
        countryCode: area.countryCode,
        country: area.countryName,
        ...(area.regionName && { region: area.regionName }),
        ...(area.locality && { locality: area.locality }),
        ...(area.otherPlaces && {
            otherPlaces: area.otherPlaces.map(({ countryCode, countryName, regionName }) => ({
                countryCode,
                country: countryName,
                ...(regionName && { region: regionName }),
            })),
        }),
        activities: [...area.activities],
        ...(area.runConvention && { runConvention: area.runConvention }),
        bbox: { minLon: region.minLon, minLat: region.minLat, maxLon: region.maxLon, maxLat: region.maxLat },
        isExcerpt: area.isExcerpt,
        liftCount: area.liftCount,
        ...(area.website && { website: area.website }),
        ...(snowReliability && { snowReliability: toSnowReliabilityDto(snowReliability) }),
        ...(area.statistics && {
            statistics: {
                runLengthKm: Object.fromEntries(
                    Object.entries(area.statistics.runLengthKm).map(([difficulty, km]) => [
                        difficulty,
                        Number(km.toFixed(RUN_LENGTH_DECIMALS)),
                    ])
                ),
                ...(area.statistics.minElevationM !== undefined && { minElevationM: Math.round(area.statistics.minElevationM) }),
                ...(area.statistics.maxElevationM !== undefined && { maxElevationM: Math.round(area.statistics.maxElevationM) }),
            },
        }),
    };
}

function toSkiAreaListItemDto(
    area: SkiArea,
    snowReliability: SnowReliability | undefined,
    snowDepth: SnowDepths | undefined
): SkiAreaListItemDto {
    const { id, name, countryCode, country, region, locality, otherPlaces, runConvention, liftCount, statistics, website } =
        toSkiAreaSummaryDto(area, snowReliability);
    return {
        id,
        name,
        countryCode,
        country,
        ...(region && { region }),
        ...(locality && { locality }),
        ...(otherPlaces && { otherPlaces }),
        ...(runConvention && { runConvention }),
        liftCount,
        location: [roundDegrees(area.anchor.lon), roundDegrees(area.anchor.lat)],
        ...(statistics && { statistics }),
        ...(website && { website }),
        ...(snowReliability && { snowReliability: toSnowReliabilityDto(snowReliability) }),
        ...(snowDepth && { snowDepth: toSnowDepthsDto(snowDepth) }),
    };
}

const roundDegrees = (degrees: number): number => Number(degrees.toFixed(LOCATION_DECIMALS));

function toSkiFeatureCollectionDto({ features, attribution }: SkiAreaFeaturesResult): SkiFeatureCollectionDto {
    return {
        type: 'FeatureCollection',
        features: [
            ...features.lifts.map((lift) => ({
                type: 'Feature' as const,
                geometry: toGeometry(lift.lines),
                properties: {
                    kind: 'lift' as const,
                    ...(lift.name && { name: lift.name }),
                    ...(lift.ref && { ref: lift.ref }),
                    ...(lift.liftType && { liftType: lift.liftType }),
                    ...(lift.tunnel && { tunnel: lift.tunnel }),
                    ...(lift.neighbour && { neighbour: true as const }),
                    ...lift.details,
                },
            })),
            ...features.runs.map((run) => ({
                type: 'Feature' as const,
                geometry: toGeometry(run.lines),
                properties: {
                    kind: 'run' as const,
                    ...(run.name && { name: run.name }),
                    ...(run.ref && { ref: run.ref }),
                    uses: [...run.uses],
                    ...(run.difficulty && { difficulty: run.difficulty }),
                    ...(run.tunnel && { tunnel: run.tunnel }),
                    ...(run.neighbour && { neighbour: true as const }),
                    ...run.details,
                    isArea: run.isArea,
                },
            })),
        ],
        attribution,
    };
}

function toGeometry(lines: readonly Polyline[]): SkiLineGeometryDto {
    return lines.length === 1
        ? { type: 'LineString', coordinates: polylineCoordinates(lines[0]!) }
        : { type: 'MultiLineString', coordinates: lines.map(polylineCoordinates) };
}

export interface SkiAreaUseCases {
    searchSkiAreas: SearchSkiAreasUseCase;
    listSkiAreas: ListSkiAreasUseCase;
    listSnowDepths: ListSnowDepthsUseCase;
    snowRatings: Pick<SnowRatings, 'isReady' | 'reliabilityOf'>;
    getSkiArea: GetSkiAreaUseCase;
    getSkiAreaFeatures: GetSkiAreaFeaturesUseCase;
}

export function registerSkiAreasRoute(
    app: FastifyInstance,
    { searchSkiAreas, listSkiAreas, listSnowDepths, snowRatings, getSkiArea, getSkiAreaFeatures }: SkiAreaUseCases
): void {
    const cacheControl = (): string => (snowRatings.isReady ? CACHE_CONTROL : UNRATED_CACHE_CONTROL);
    const toSummary = (area: SkiArea): SkiAreaSummaryDto => toSkiAreaSummaryDto(area, snowRatings.reliabilityOf(area.id));

    app.get('/api/v1/ski-areas', async (request, reply): Promise<SkiAreaSearchResultDto> => {
        const parsed = searchQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const result = searchSkiAreas.execute(parsed.data.q, parsed.data.limit);
        void reply.header('Cache-Control', cacheControl());
        return { items: result.items.map(toSummary), catalogVersion: result.catalogVersion };
    });

    app.get('/api/v1/ski-areas/list', async (_request, reply): Promise<SkiAreaListDto> => {
        const { items, catalogVersion } = listSkiAreas.execute();
        const snowDepths = listSnowDepths.execute();
        void reply.header('Cache-Control', cacheControl());
        return {
            items: items.map((area) => toSkiAreaListItemDto(area, snowRatings.reliabilityOf(area.id), snowDepths.get(area.id))),
            catalogVersion,
        };
    });

    app.get('/api/v1/ski-areas/:id', async (request, reply): Promise<SkiAreaSummaryDto> => {
        const parsed = idParamsSchema.safeParse(request.params);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const area = getSkiArea.execute(parsed.data.id);
        void reply.header('Cache-Control', cacheControl());
        return toSummary(area);
    });

    app.get('/api/v1/ski-areas/:id/features', async (request, reply): Promise<SkiFeatureCollectionDto> => {
        const parsed = idParamsSchema.safeParse(request.params);
        if (!parsed.success) {
            throw new RequestValidationError(z.prettifyError(parsed.error));
        }
        const result = await getSkiAreaFeatures.execute(parsed.data.id);
        void reply.header('Cache-Control', CACHE_CONTROL);
        return toSkiFeatureCollectionDto(result);
    });
}
