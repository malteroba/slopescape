import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type BuildingDto, MAP_LAYER_IDS, type MapLayerDto, type MapLayerFeatureDtos, type MapLayerId } from '@slopescape/contracts';
import type { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import type { Building } from '@/domain/buildings';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { RequestValidationError } from './problem-mapper';
import { bboxQuerySchema, toBoundingBox } from './query-schemas';

/** The layers served by the route with the domain type of their features. */
export type MapLayers = {
    buildings: MapLayerDefinition<Building>;
};

const paramsSchema = z.object({ layer: z.enum(MAP_LAYER_IDS) });
const querySchema = z.object({ bbox: bboxQuerySchema });

const CACHE_CONTROL = 'public, max-age=86400';

export function toBuildingDto(building: Building): BuildingDto {
    const { shape } = building;
    return {
        id: building.id,
        category: building.category,
        shape:
            shape.type === 'footprint'
                ? { type: 'footprint', ring: shape.ring.map(([lon, lat]) => [lon, lat]) }
                : {
                      type: 'point',
                      position: [shape.position[0], shape.position[1]],
                      ...(shape.bearingDeg !== undefined && { bearingDeg: shape.bearingDeg }),
                  },
        ...(building.name !== undefined && { name: building.name }),
        ...(building.height !== undefined && { height: building.height }),
        ...(building.levels !== undefined && { levels: building.levels }),
    };
}

const TO_DTO: { [L in MapLayerId]: (feature: never) => MapLayerFeatureDtos[L] } = {
    buildings: toBuildingDto,
};

export function registerMapLayersRoute(app: FastifyInstance, getMapLayer: GetMapLayerUseCase<MapLayers>): void {
    app.get('/api/v1/layers/:layer', async (request, reply): Promise<MapLayerDto> => {
        const params = paramsSchema.safeParse(request.params);
        if (!params.success) throw new RequestValidationError(z.prettifyError(params.error));
        const query = querySchema.safeParse(request.query);
        if (!query.success) throw new RequestValidationError(z.prettifyError(query.error));
        const { layer } = params.data;
        const result = await getMapLayer.execute(layer, toBoundingBox(query.data.bbox));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return { layer, features: result.features.map((feature) => TO_DTO[layer](feature as never)), attribution: result.attribution };
    });
}
