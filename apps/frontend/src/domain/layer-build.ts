import type { AvalancheBarrier } from './avalanche-barrier';
import { buildAvalancheBarrierWalls } from './avalanche-barrier-walls';
import { buildBoulders } from './boulders';
import type { Building } from './building';
import { buildBuildingBlocks, buildBuildingOutlines, buildLiftStationOutlines } from './building-blocks';
import type { BusRoute } from './bus-route';
import type { Cliff } from './cliff';
import { buildCliffFaces } from './cliff-faces';
import { buildLiftStationPins, buildLiftTargets, buildRunTargets } from './feature-info';
import { buildLifts } from './feature-layers';
import type { ForestClearings } from './forest-aisles';
import { buildForest } from './forest-canopy';
import type { LabelCategory } from './label-category';
import { type Label, buildLabels } from './labels';
import type { LandCoverFeature } from './land-cover';
import type { Landmarks } from './landmark';
import { type LayerGeometry, layerGeometry } from './layer-geometry';
import { buildMedical } from './medical';
import { buildPistes } from './piste-surfaces';
import type { Poi } from './poi';
import type { RenderingStyle } from './rendering-style';
import { buildRestaurants } from './restaurants';
import type { Road } from './road';
import { buildRoads } from './road-surfaces';
import { buildTrees } from './single-trees';
import type { RunConvention } from './ski-area';
import type { SkiFeature } from './ski-feature';
import { buildSkiServices } from './ski-services';
import { tileSolid } from './small-objects';
import { withSnow } from './snow';
import type { TerrainModel } from './terrain-model';
import { buildTransport } from './transport';
import type { Tree } from './tree';
import { buildRoadStructures, buildRunPortals, shortenRunsToPortals, withoutBuildingsInPortals } from './tunnel-structures';
import type { UnitSystem } from './units';
import { buildStreamLines, buildWater } from './water-surfaces';

/**
 * What to build for a map layer: plain, serialisable data, so that the geometry can be built in another thread
 * (ADR-0021). The rendering style is part of it, and for layers with texts the units (metric if not given, FR-SET-004).
 */
export type LayerBuild =
    | { kind: 'lifts'; features: readonly SkiFeature[]; style: Pick<RenderingStyle, 'lifts'> }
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
          style: Pick<RenderingStyle, 'rocks' | 'cliffs' | 'smallObjects' | 'landCover'>;
      }
    | { kind: 'trees'; trees: readonly Tree[]; style: Pick<RenderingStyle, 'trees' | 'smallObjects'> }
    | { kind: 'water'; landCover: readonly LandCoverFeature[]; style: Pick<RenderingStyle, 'water'> }
    | { kind: 'streams'; landCover: readonly LandCoverFeature[]; style: Pick<RenderingStyle, 'streams'> }
    | { kind: 'roads'; roads: readonly Road[]; tunnels: readonly Road[]; style: Pick<RenderingStyle, 'roads' | 'landCover'> }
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

/** Flags and pins with the visibility distance of their label category. */
const withDistance = (
    labels: readonly Label[],
    { categoryMaxDistances }: RenderingStyle['labels'],
    categoryOf: (label: Label) => LabelCategory
): Label[] => labels.map((label) => ({ ...label, maxDistance: categoryMaxDistances[categoryOf(label)] }));

/** Places a layer on the terrain; boulders, single trees, buildings and avalanche barriers as small objects. */
export function buildLayerGeometry(build: LayerBuild, model: TerrainModel): LayerGeometry {
    switch (build.kind) {
        case 'lifts': {
            const lifts = buildLifts(build.features, model, build.style.lifts);
            return layerGeometry({ lines: [lifts.lines], solids: [lifts.pylons] });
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
            return layerGeometry({ surfaces: [buildWater(build.landCover, model, paint)] });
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
            return layerGeometry({
                surfaces: [buildRoads(build.roads, model, roads)],
                lines: [structures.lines],
                ground: structures.ground,
                solids: [withSnow(structures.solids, roads.structureSnowCover, landCover.background), structures.ramps],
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
                solids: [withSnow(portals.solids, roads.structureSnowCover, landCover.background), portals.ramps],
                ground: portals.ground,
                lines: [pistes.centerLines, pistes.tunnels],
                surfaces: pistes.surfaces,
                targets: buildRunTargets(build.features, model, build.style.runs, build.units, build.runConvention),
            });
        }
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
            const { rocks, cliffs, smallObjects } = build.style;
            const boulders = withSnow(buildBoulders(build.landCover, model, rocks), rocks.snowCover, build.style.landCover.background);
            return layerGeometry({
                // rock faces shape the view from afar, so they are not small objects
                solids: [buildCliffFaces(build.cliffs, model, cliffs)],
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
