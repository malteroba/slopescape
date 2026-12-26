import { type Label, buildLabels } from '@/domain/feature-info/labels';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { tileSolid } from '@/domain/geometry/small-objects';
import type { AvalancheBarrier } from '@/domain/map-data/avalanche-barrier';
import type { Building } from '@/domain/map-data/building';
import type { BusRoute } from '@/domain/map-data/bus-route';
import type { Cliff } from '@/domain/map-data/cliff';
import type { Dam } from '@/domain/map-data/dam';
import type { LabelCategory } from '@/domain/map-data/label-category';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { Landmarks } from '@/domain/map-data/landmark';
import type { Poi } from '@/domain/map-data/poi';
import type { Road } from '@/domain/map-data/road';
import type { RunConvention, SkiFeature } from '@/domain/map-data/ski-feature';
import type { Tree } from '@/domain/map-data/tree';
import { buildAvalancheBarrierWalls } from '@/domain/map-features/avalanche-barrier-walls';
import { buildBoulders } from '@/domain/map-features/boulders';
import { buildBridges, layBridges } from '@/domain/map-features/bridges';
import { buildBuildingBlocks, buildBuildingOutlines, buildLiftStationOutlines } from '@/domain/map-features/building-blocks';
import { buildCliffFaces } from '@/domain/map-features/cliff-faces';
import { damShoreGround } from '@/domain/map-features/dam-shores';
import { buildDamWalls, layDams, layRoadsOnDams } from '@/domain/map-features/dam-walls';
import { type ForestClearings, forestAisles } from '@/domain/map-features/forest-aisles';
import { buildForest } from '@/domain/map-features/forest-canopy';
import { buildMedical } from '@/domain/map-features/medical';
import { buildRestaurants } from '@/domain/map-features/restaurants';
import { buildRoads } from '@/domain/map-features/road-surfaces';
import { buildTrees } from '@/domain/map-features/single-trees';
import { buildSkiServices } from '@/domain/map-features/ski-services';
import { withSnow } from '@/domain/map-features/snow';
import { buildTransport } from '@/domain/map-features/transport';
import {
    buildRoadStructures,
    buildRunPortals,
    shortenRoadsToPortals,
    shortenRunsToPortals,
    withoutBuildingsInPortals,
} from '@/domain/map-features/tunnel-structures';
import { buildStreamLines, buildWater, damShores } from '@/domain/map-features/water-surfaces';
import type { UnitSystem } from '@/domain/shared/units';
import { buildLifts } from '@/domain/ski/lifts';
import { buildPistes } from '@/domain/ski/piste-surfaces';
import { buildLiftStationPins, buildLiftTargets, buildRunTargets } from '@/domain/ski/ski-targets';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { type LayerGeometry, layerGeometry } from './layer-geometry';

/**
 * What to build for a map layer: plain, serialisable data, so that the geometry can be built in another thread
 * (ADR-0021). The rendering style is part of it, and for layers with texts the units (metric if not given, FR-SET-004).
 */
export type LayerBuild =
    | { kind: 'lifts'; features: readonly SkiFeature[]; style: Pick<RenderingStyle, 'lifts' | 'smallObjects'> }
    | {
          kind: 'lift-targets';
          features: readonly SkiFeature[];
          /** Their station buildings are found among these. */
          buildings: readonly Building[];
          /** Whether to show a pin on the station buildings. */
          stationPins: boolean;
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'lifts' | 'buildings' | 'labels'>;
      }
    | {
          kind: 'runs';
          features: readonly SkiFeature[];
          runConvention?: RunConvention;
          units?: UnitSystem;
          /** `roads`: how the portals of tunnels look. */
          style: Pick<RenderingStyle, 'runs' | 'roads' | 'landCover'>;
      }
    | {
          /** The runs to find, nothing drawn (FR-SEARCH-021). */
          kind: 'run-targets';
          features: readonly SkiFeature[];
          runConvention?: RunConvention;
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'runs'>;
      }
    | {
          kind: 'buildings';
          buildings: readonly Building[];
          /** Buildings in front of road tunnels are left out. */
          roads: readonly Road[];
          tunnels: readonly Road[];
          style: Pick<RenderingStyle, 'buildings' | 'roads' | 'lifts' | 'smallObjects' | 'landCover'>;
      }
    | {
          kind: 'forest';
          landCover: readonly LandCoverFeature[];
          clearings: ForestClearings;
          style: Pick<RenderingStyle, 'forest' | 'runs' | 'buildings' | 'roads' | 'water' | 'landCover'>;
      }
    | {
          kind: 'rocks';
          landCover: readonly LandCoverFeature[];
          cliffs: readonly Cliff[];
          /** Open ground the rock faces leave free: runs, buildings, roads and water. */
          clearings: ForestClearings;
          style: Pick<
              RenderingStyle,
              'rocks' | 'cliffs' | 'forest' | 'runs' | 'buildings' | 'roads' | 'water' | 'smallObjects' | 'landCover'
          >;
      }
    | { kind: 'trees'; trees: readonly Tree[]; style: Pick<RenderingStyle, 'trees' | 'smallObjects'> }
    | {
          kind: 'water';
          landCover: readonly LandCoverFeature[];
          /** The water is led up to their walls. */
          dams: readonly Dam[];
          style: Pick<RenderingStyle, 'water' | 'dams'>;
      }
    | { kind: 'streams'; landCover: readonly LandCoverFeature[]; style: Pick<RenderingStyle, 'streams'> }
    | {
          kind: 'roads';
          roads: readonly Road[];
          tunnels: readonly Road[];
          /** Roads along them run over their crown. */
          dams: readonly Dam[];
          style: Pick<RenderingStyle, 'roads' | 'dams' | 'landCover'>;
      }
    | { kind: 'dams'; dams: readonly Dam[]; water: readonly LandCoverFeature[]; style: Pick<RenderingStyle, 'dams' | 'landCover'> }
    | { kind: 'labels'; landmarks: Landmarks; units?: UnitSystem; style: Pick<RenderingStyle, 'labels'> }
    | {
          kind: 'restaurants';
          pois: readonly Poi[];
          /** Their houses are found among these. */
          buildings: readonly Building[];
          /** Whether to show a pin on every restaurant. */
          pins: boolean;
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'labels'>;
      }
    | {
          kind: 'ski-services';
          pois: readonly Poi[];
          /** Their houses are found among these. */
          buildings: readonly Building[];
          /** Whether to show a pin on every ski service. */
          pins: boolean;
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'skiServices' | 'labels'>;
      }
    | {
          kind: 'medical';
          pois: readonly Poi[];
          /** Their houses are found among these. */
          buildings: readonly Building[];
          /** Whether to show a pin on every medical place. */
          pins: boolean;
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'medical' | 'labels'>;
      }
    | {
          kind: 'transport';
          pois: readonly Poi[];
          /** Their buildings (e.g. a station, a parking garage) are found among these. */
          buildings: readonly Building[];
          /** Whether to show a pin on every bus stop and train station. */
          publicTransportPins: boolean;
          /** Whether to show a pin on every parking lot. */
          parkingPins: boolean;
          /** Lines at the stops, highlighted with them (FR-FEAT-020). */
          busRoutes: readonly BusRoute[];
          units?: UnitSystem;
          style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'transport' | 'labels'>;
      }
    | {
          kind: 'avalanche-barriers';
          barriers: readonly AvalancheBarrier[];
          style: Pick<RenderingStyle, 'avalancheBarriers' | 'smallObjects'>;
      };

/** Pylons stand far apart: in the tiles of the other small objects there would be a draw call for every few of them. */
const PYLON_TILE_SIZE_M = 1000;

/** Flags and pins with the visibility distance of their label category. */
const withDistance = (
    labels: readonly Label[],
    { categoryMaxDistances }: RenderingStyle['labels'],
    categoryOf: (label: Label) => LabelCategory
): Label[] => labels.map((label) => ({ ...label, maxDistance: categoryMaxDistances[categoryOf(label)] }));

/** Places a layer on the terrain; boulders, single trees, buildings, avalanche barriers and lift pylons as small objects. */
export function buildLayerGeometry(build: LayerBuild, model: TerrainModel): LayerGeometry {
    switch (build.kind) {
        case 'lifts': {
            const lifts = buildLifts(build.features, model, build.style.lifts);
            return layerGeometry({
                lines: [lifts.lines],
                smallObjects: tileSolid(lifts.pylons, PYLON_TILE_SIZE_M, { distance: build.style.smallObjects.pylonDistance }),
                vehicles: lifts.vehicles,
            });
        }
        case 'lift-targets': {
            const { lifts, buildings, labels } = build.style;
            const stationBuildings = build.buildings.filter((building) => building.category === 'lift-station');
            const outlines = buildBuildingOutlines(stationBuildings, model, buildings, lifts.cableHeight);
            const { targets, pins } = buildLiftStationPins(
                buildLiftTargets(build.features, model, lifts, build.units),
                outlines,
                lifts.color,
                build.stationPins
            );
            return layerGeometry({ targets, labels: withDistance(pins, labels, () => 'lift-stations') });
        }
        case 'water': {
            const { lakeColor, riverColor, riverWidth, offset } = build.style.water;
            const paint = { areaColor: lakeColor, waterways: { river: { color: riverColor, width: riverWidth } }, offset };
            return layerGeometry({
                surfaces: [buildWater(build.landCover, model, paint, damShores(build.dams, build.landCover, model, build.style.dams))],
            });
        }
        case 'labels':
            return layerGeometry({
                labels: withDistance(buildLabels(build.landmarks, model, build.style.labels, build.units), build.style.labels, (label) =>
                    label.kind === 'peak' ? 'peaks' : 'places'
                ),
            });
        case 'restaurants': {
            const { buildings, lifts, labels } = build.style;
            const { targets, pins } = buildRestaurants(build.pois, build.buildings, model, buildings, lifts.cableHeight, {
                pins: build.pins,
                units: build.units,
            });
            return layerGeometry({ targets, labels: withDistance(pins, labels, () => 'restaurants') });
        }
        case 'ski-services': {
            const { buildings, lifts, skiServices, labels } = build.style;
            const { targets, pins } = buildSkiServices(
                build.pois,
                build.buildings,
                model,
                buildings,
                lifts.cableHeight,
                skiServices.color,
                {
                    pins: build.pins,
                    units: build.units,
                }
            );
            return layerGeometry({ targets, labels: withDistance(pins, labels, () => 'ski-services') });
        }
        case 'medical': {
            const { buildings, lifts, medical, labels } = build.style;
            const { targets, pins } = buildMedical(build.pois, build.buildings, model, buildings, lifts.cableHeight, medical.color, {
                pins: build.pins,
                units: build.units,
            });
            return layerGeometry({ targets, labels: withDistance(pins, labels, () => 'medical') });
        }
        case 'transport': {
            const { buildings, lifts, transport, labels } = build.style;
            const { targets, pins } = buildTransport(
                build.pois,
                build.buildings,
                model,
                { buildings, transport, cableHeight: lifts.cableHeight },
                { publicTransportPins: build.publicTransportPins, parkingPins: build.parkingPins, units: build.units },
                build.busRoutes
            );
            return layerGeometry({
                targets,
                labels: withDistance(pins, labels, (pin) => (pin.icon === 'parking' ? 'parking' : 'public-transport')),
            });
        }
        case 'roads': {
            const { roads, landCover } = build.style;
            const structures = buildRoadStructures(build.roads, build.tunnels, model, roads);
            const onDams = layRoadsOnDams(build.roads, layDams(build.dams, model, build.style.dams), model, roads);
            const overValleys = layBridges(onDams.roads, model, roads);
            const bridges = [...overValleys.bridges, ...onDams.bridges];
            const onGround = overValleys.roads;
            const { deck, solid } = buildBridges(bridges, onGround, model, roads);
            return layerGeometry({
                surfaces: [
                    buildRoads(shortenRoadsToPortals(onGround, build.tunnels, model, roads), model, roads, bridges),
                    ...(bridges.length > 0 ? [deck] : []),
                ],
                lines: [structures.lines],
                ground: structures.ground,
                solids: [
                    withSnow(structures.solids, roads.structureSnowCover, landCover.background),
                    withSnow(solid, roads.structureSnowCover, landCover.background),
                    structures.openings,
                ],
            });
        }
        case 'dams': {
            const { dams, landCover } = build.style;
            // large enough to shape the view from afar, so they are not small objects
            return layerGeometry({
                solids: [withSnow(buildDamWalls(build.dams, model, dams), dams.snowCover, landCover.background)],
                ground: damShoreGround(damShores(build.dams, build.water, model, dams)),
            });
        }
        case 'streams':
            return layerGeometry({ lines: [buildStreamLines(build.landCover, model, build.style.streams)] });
        case 'runs': {
            const pistes = buildPistes(
                shortenRunsToPortals(build.features, model, build.style),
                model,
                build.style.runs,
                build.runConvention
            );
            const { roads, landCover } = build.style;
            const portals = buildRunPortals(build.features, model, build.style);
            return layerGeometry({
                solids: [withSnow(portals.solids, roads.structureSnowCover, landCover.background), portals.openings],
                ground: portals.ground,
                lines: [pistes.centerLines, pistes.tunnels],
                surfaces: pistes.surfaces,
                targets: buildRunTargets(build.features, model, build.style.runs, build.units, build.runConvention),
            });
        }
        case 'run-targets':
            return layerGeometry({
                targets: buildRunTargets(build.features, model, build.style.runs, build.units, build.runConvention),
            });
        case 'buildings': {
            const { buildings, lifts, smallObjects, roads } = build.style;
            const shown = withoutBuildingsInPortals(build.buildings, build.roads, build.tunnels, model, roads);
            const blocks = buildBuildingBlocks(shown, model, buildings, lifts.cableHeight);
            const snowy = withSnow(blocks, buildings.snowCover, build.style.landCover.background);
            return layerGeometry({
                smallObjects: tileSolid(snowy, smallObjects.tileSize, { distancePerMetre: smallObjects.buildingDistancePerMetre }),
                liftStations: buildLiftStationOutlines(build.buildings, model, buildings, lifts.cableHeight),
            });
        }
        case 'forest':
            return layerGeometry({
                solids: [
                    withSnow(
                        buildForest(build.landCover, build.clearings, model, build.style),
                        build.style.forest.snowCover,
                        build.style.landCover.background
                    ),
                ],
            });
        case 'rocks': {
            const { rocks, cliffs, smallObjects, landCover } = build.style;
            const openGround = forestAisles(build.clearings, new LocalProjection(model.origin), build.style);
            const faces = buildCliffFaces(build.cliffs, model, cliffs, landCover, openGround);
            const boulders = withSnow(buildBoulders(build.landCover, model, rocks), rocks.snowCover, landCover.background);
            return layerGeometry({
                // rock faces shape the view from afar, so they are not small objects
                solids: [withSnow(faces, cliffs.snowCover, landCover.background)],
                smallObjects: tileSolid(boulders, smallObjects.tileSize, { distancePerMetre: smallObjects.boulderDistancePerMetre }),
            });
        }
        case 'trees': {
            const { trees, smallObjects } = build.style;
            const solid = buildTrees(build.trees, model, trees);
            return layerGeometry({
                smallObjects: tileSolid(solid, smallObjects.tileSize, { distancePerMetre: smallObjects.treeDistancePerMetre }),
            });
        }
        case 'avalanche-barriers': {
            const { avalancheBarriers, smallObjects } = build.style;
            const walls = buildAvalancheBarrierWalls(build.barriers, model, avalancheBarriers);
            return layerGeometry({
                smallObjects: tileSolid(walls, smallObjects.tileSize, { distance: smallObjects.avalancheBarrierDistance }),
            });
        }
    }
}
