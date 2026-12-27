import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
    type AvalancheBarrierDto,
    type BuildingDto,
    type BusRouteDto,
    type CliffDto,
    type DamDto,
    type LandCoverDto,
    type LonLatDto,
    MAP_LAYER_IDS,
    type MapLayerDto,
    type MapLayerFeatureDtos,
    type MapLayerId,
    type PathDto,
    type PeakDto,
    type PlaceDto,
    type PoiDto,
    type RoadDto,
    type TreeDto,
} from '@slopescape/contracts';
import type { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import type { AvalancheBarrier } from '@/domain/avalanche-barriers';
import type { Building } from '@/domain/buildings';
import type { BusRoute } from '@/domain/bus-routes';
import type { Cliff } from '@/domain/cliffs';
import type { Dam } from '@/domain/dams';
import type { LandCover } from '@/domain/land-cover';
import type { MapLayerDefinition } from '@/domain/map-layer';
import type { LonLat } from '@/domain/osm-element';
import type { Path } from '@/domain/paths';
import type { Peak } from '@/domain/peaks';
import type { Place } from '@/domain/places';
import type { Poi } from '@/domain/pois';
import type { Road } from '@/domain/roads';
import type { Tree } from '@/domain/trees';
import { RequestValidationError } from './problem-mapper';
import { bboxQuerySchema, toBoundingBox } from './query-schemas';

/** The layers served by the route with the domain type of their features. */
export type MapLayers = {
    'buildings': MapLayerDefinition<Building>;
    'landcover': MapLayerDefinition<LandCover>;
    'trees': MapLayerDefinition<Tree>;
    'avalanche-barriers': MapLayerDefinition<AvalancheBarrier>;
    'cliffs': MapLayerDefinition<Cliff>;
    'dams': MapLayerDefinition<Dam>;
    'roads': MapLayerDefinition<Road>;
    'peaks': MapLayerDefinition<Peak>;
    'places': MapLayerDefinition<Place>;
    'pois': MapLayerDefinition<Poi>;
    'paths': MapLayerDefinition<Path>;
    'bus-routes': MapLayerDefinition<BusRoute>;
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

/** Clipped coordinates to 7 decimals (about 1 cm), which keeps large land-cover responses small. */
const rounded = ([lon, lat]: LonLat): LonLatDto => [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];

export function toLandCoverDto(feature: LandCover): LandCoverDto {
    return feature.type === 'area'
        ? { id: feature.id, type: 'area', kind: feature.kind, rings: feature.rings.map((ring) => ring.map(rounded)) }
        : { id: feature.id, type: 'line', kind: feature.kind, line: feature.line.map(rounded) };
}

export function toTreeDto(tree: Tree): TreeDto {
    const details = {
        id: tree.id,
        ...(tree.leafType !== undefined && { leafType: tree.leafType }),
        ...(tree.height !== undefined && { height: tree.height }),
    };
    return tree.type === 'tree'
        ? { ...details, type: 'tree', position: rounded(tree.position) }
        : { ...details, type: 'row', line: tree.line.map(rounded) };
}

export function toAvalancheBarrierDto(barrier: AvalancheBarrier): AvalancheBarrierDto {
    return { id: barrier.id, line: barrier.line.map(rounded) };
}

export function toCliffDto(cliff: Cliff): CliffDto {
    return { id: cliff.id, line: cliff.line.map(rounded) };
}

export function toDamDto(dam: Dam): DamDto {
    return { id: dam.id, ring: dam.ring.map(rounded) };
}

export function toRoadDto(road: Road): RoadDto {
    return { id: road.id, roadClass: road.roadClass, ...(road.structure && { structure: road.structure }), line: road.line.map(rounded) };
}

export function toPeakDto(peak: Peak): PeakDto {
    return {
        id: peak.id,
        kind: peak.kind,
        position: rounded(peak.position),
        ...(peak.name !== undefined && { name: peak.name }),
        ...(peak.elevationM !== undefined && { elevationM: peak.elevationM }),
    };
}

export function toPlaceDto(place: Place): PlaceDto {
    return { id: place.id, kind: place.kind, name: place.name, position: rounded(place.position) };
}

export function toPoiDto(poi: Poi): PoiDto {
    return {
        id: poi.id,
        category: poi.category,
        kind: poi.kind,
        position: rounded(poi.position),
        ...(poi.name !== undefined && { name: poi.name }),
        ...(poi.cuisines !== undefined && { cuisines: poi.cuisines }),
        ...(poi.website !== undefined && { website: poi.website }),
        ...(poi.phone !== undefined && { phone: poi.phone }),
        ...(poi.outdoorSeating !== undefined && { outdoorSeating: poi.outdoorSeating }),
        ...(poi.vegetarian !== undefined && { vegetarian: poi.vegetarian }),
        ...(poi.vegan !== undefined && { vegan: poi.vegan }),
        ...(poi.parkingType !== undefined && { parkingType: poi.parkingType }),
        ...(poi.capacity !== undefined && { capacity: poi.capacity }),
        ...(poi.fee !== undefined && { fee: poi.fee }),
        ...(poi.disabledSpaces !== undefined && { disabledSpaces: poi.disabledSpaces }),
        ...(poi.charge !== undefined && { charge: poi.charge }),
        ...(poi.openingHours !== undefined && { openingHours: poi.openingHours }),
        ...(poi.access !== undefined && { access: poi.access }),
        ...(poi.parkRide !== undefined && { parkRide: poi.parkRide }),
        ...(poi.operator !== undefined && { operator: poi.operator }),
        ...(poi.network !== undefined && { network: poi.network }),
        ...(poi.routeRefs !== undefined && { routeRefs: poi.routeRefs }),
        ...(poi.shelter !== undefined && { shelter: poi.shelter }),
        ...(poi.bench !== undefined && { bench: poi.bench }),
        ...(poi.lit !== undefined && { lit: poi.lit }),
        ...(poi.departuresBoard !== undefined && { departuresBoard: poi.departuresBoard }),
        ...(poi.wheelchair !== undefined && { wheelchair: poi.wheelchair }),
        ...(poi.email !== undefined && { email: poi.email }),
        ...(poi.address !== undefined && { address: poi.address }),
        ...(poi.facebook !== undefined && { facebook: poi.facebook }),
        ...(poi.brand !== undefined && { brand: poi.brand }),
        ...(poi.rentals !== undefined && { rentals: poi.rentals }),
        ...(poi.repair !== undefined && { repair: poi.repair }),
        ...(poi.sports !== undefined && { sports: poi.sports }),
        ...(poi.locationNote !== undefined && { locationNote: poi.locationNote }),
        ...(poi.indoor !== undefined && { indoor: poi.indoor }),
        ...(poi.specialities !== undefined && { specialities: poi.specialities }),
    };
}

export function toPathDto(path: Path): PathDto {
    return { id: path.id, pathClass: path.pathClass, ...(path.structure && { structure: path.structure }), line: path.line.map(rounded) };
}

export function toBusRouteDto(route: BusRoute): BusRouteDto {
    return {
        id: route.id,
        ...(route.ref !== undefined && { ref: route.ref }),
        ...(route.name !== undefined && { name: route.name }),
        ...(route.from !== undefined && { from: route.from }),
        ...(route.to !== undefined && { to: route.to }),
        ...(route.operator !== undefined && { operator: route.operator }),
        ...(route.network !== undefined && { network: route.network }),
        ...(route.colour !== undefined && { colour: route.colour }),
        stops: route.stops.map((stop) => ({ id: stop.id, position: rounded(stop.position) })),
        lines: route.lines.map((line) => line.map(rounded)),
    };
}

const TO_DTO: { [L in MapLayerId]: (feature: never) => MapLayerFeatureDtos[L] } = {
    'buildings': toBuildingDto,
    'landcover': toLandCoverDto,
    'trees': toTreeDto,
    'avalanche-barriers': toAvalancheBarrierDto,
    'cliffs': toCliffDto,
    'dams': toDamDto,
    'roads': toRoadDto,
    'peaks': toPeakDto,
    'places': toPlaceDto,
    'pois': toPoiDto,
    'paths': toPathDto,
    'bus-routes': toBusRouteDto,
};

/** A `Map` has no inherited keys like `constructor`, so a name from a URL finds only the functions above. */
const TO_DTO_BY_LAYER: ReadonlyMap<string, (feature: never) => MapLayerFeatureDtos[MapLayerId]> = new Map(Object.entries(TO_DTO));

export function registerMapLayersRoute(app: FastifyInstance, getMapLayer: GetMapLayerUseCase<MapLayers>): void {
    app.get('/api/v1/layers/:layer', async (request, reply): Promise<MapLayerDto> => {
        const params = paramsSchema.safeParse(request.params);
        if (!params.success) throw new RequestValidationError(z.prettifyError(params.error));
        const query = querySchema.safeParse(request.query);
        if (!query.success) throw new RequestValidationError(z.prettifyError(query.error));
        const { layer } = params.data;
        const toDto = TO_DTO_BY_LAYER.get(layer);
        if (!toDto) throw new RequestValidationError(`Unknown map layer "${layer}".`);
        const result = await getMapLayer.execute(layer, toBoundingBox(query.data.bbox));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return { layer, features: result.features.map((feature) => toDto(feature as never)), attribution: result.attribution };
    });
}
