import compress from '@fastify/compress';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { PROBLEM_CONTENT_TYPE, TERRAIN_CONTENT_TYPE } from '@slopescape/contracts';
import type { SnowRatings } from '@/application/services/snow-ratings';
import type { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import type { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import type { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import type { GetSkiAreaFeaturesUseCase } from '@/application/usecases/get-ski-area-features-use-case';
import type { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import type { GetStatusUseCase } from '@/application/usecases/get-status-use-case';
import type { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import type { GetTextureUseCase } from '@/application/usecases/get-texture-use-case';
import type { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import type { ListSnowDepthsUseCase } from '@/application/usecases/list-snow-depths-use-case';
import type { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { registerAttributionsRoute } from './attributions-route';
import { type BaseMapDependencies, registerBaseMapRoute } from './base-map-route';
import { type LegalPages, registerLegalRoutes } from './legal-route';
import { type MapLayers, registerMapLayersRoute } from './map-layers-route';
import { toProblem } from './problem-mapper';
import { registerRegionsRoute } from './regions-route';
import { registerSkiAreasRoute } from './ski-areas-route';
import { registerStaticFiles } from './static-files';
import { registerStatusRoute } from './status-route';
import { registerTerrainRoute } from './terrain-route';
import { registerTextureRoute } from './texture-route';
import { type WeatherUseCases, registerWeatherRoutes } from './weather-route';

/**
 * The binary terrain format is not in mime-db, so `@fastify/compress` would send it uncompressed; all other types keep
 * the library's mime-db check.
 */
const isTerrain = (type: string): boolean => type.split(';', 1)[0]!.trim().toLowerCase() === TERRAIN_CONTENT_TYPE;

export interface ServerDependencies {
    getTerrain: GetTerrainUseCase;
    getRegions: GetRegionsUseCase;
    getAttributions: GetAttributionsUseCase;
    getTexture: GetTextureUseCase;
    searchSkiAreas: SearchSkiAreasUseCase;
    listSkiAreas: ListSkiAreasUseCase;
    listSnowDepths: ListSnowDepthsUseCase;
    snowRatings: Pick<SnowRatings, 'isReady' | 'reliabilityOf'>;
    getSkiArea: GetSkiAreaUseCase;
    getSkiAreaFeatures: GetSkiAreaFeaturesUseCase;
    getMapLayer: GetMapLayerUseCase<MapLayers>;
    baseMap: BaseMapDependencies;
    getStatus: GetStatusUseCase;
    weather: WeatherUseCases;
    /** The operator's legal notice and privacy policy (ADR-0034); without them, no page is offered. */
    legalPages?: LegalPages;
}

export interface ServerOptions {
    fastify?: FastifyServerOptions;
    /** Directory of the built frontend; when set, it is served under `/`. */
    staticDir?: string;
}

export async function buildServer(deps: ServerDependencies, options: ServerOptions = {}): Promise<FastifyInstance> {
    const app = Fastify(options.fastify);
    await app.register(compress, { customTypes: isTerrain });

    app.setErrorHandler((error, request, reply) => {
        const problem = toProblem(error);
        if (problem.status >= 500) {
            request.log.error(error);
        }
        return reply.status(problem.status).type(PROBLEM_CONTENT_TYPE).send(problem);
    });

    app.get('/api/v1/health', async () => ({ status: 'ok' }));
    registerTerrainRoute(app, deps.getTerrain);
    registerRegionsRoute(app, deps.getRegions);
    registerAttributionsRoute(app, deps.getAttributions);
    registerTextureRoute(app, deps.getTexture);
    registerSkiAreasRoute(app, deps);
    registerMapLayersRoute(app, deps.getMapLayer);
    registerBaseMapRoute(app, deps.baseMap);
    registerWeatherRoutes(app, deps.weather);
    registerStatusRoute(app, deps.getStatus);
    if (deps.legalPages) registerLegalRoutes(app, deps.legalPages);
    if (options.staticDir) await registerStaticFiles(app, options.staticDir);

    return app;
}
