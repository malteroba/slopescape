import type { AvalancheBarrier } from './avalanche-barrier';
import { buildAvalancheBarrierWalls } from './avalanche-barrier-walls';
import { buildBoulders } from './boulders';
import type { Building } from './building';
import { buildBuildingBlocks } from './building-blocks';
import type { Cliff } from './cliff';
import { buildCliffFaces } from './cliff-faces';
import { buildLifts } from './feature-layers';
import type { ForestClearings } from './forest-aisles';
import { buildForest } from './forest-canopy';
import type { LandCoverFeature } from './land-cover';
import { type LayerGeometry, layerGeometry } from './layer-geometry';
import { buildPistes } from './piste-surfaces';
import type { RenderingStyle } from './rendering-style';
import { buildTrees } from './single-trees';
import type { SkiFeature } from './ski-feature';
import type { TerrainModel } from './terrain-model';
import type { Tree } from './tree';

/**
 * What to build for a map layer: plain, serialisable data, so that the geometry can be built in another thread
 * (ADR-0021). The rendering style is part of it.
 */
export type LayerBuild =
    | { kind: 'ski-features'; features: readonly SkiFeature[]; style: Pick<RenderingStyle, 'pistes' | 'lifts'> }
    | { kind: 'buildings'; buildings: readonly Building[]; style: Pick<RenderingStyle, 'buildings' | 'lifts'> }
    | {
          kind: 'forest';
          landCover: readonly LandCoverFeature[];
          clearings: ForestClearings;
          style: Pick<RenderingStyle, 'forest' | 'pistes' | 'buildings'>;
      }
    | { kind: 'rocks'; landCover: readonly LandCoverFeature[]; cliffs: readonly Cliff[]; style: Pick<RenderingStyle, 'rocks' | 'cliffs'> }
    | { kind: 'trees'; trees: readonly Tree[]; style: Pick<RenderingStyle, 'trees'> }
    | { kind: 'avalanche-barriers'; barriers: readonly AvalancheBarrier[]; style: Pick<RenderingStyle, 'avalancheBarriers'> };

/** Places a layer on the terrain. */
export function buildLayerGeometry(build: LayerBuild, model: TerrainModel): LayerGeometry {
    switch (build.kind) {
        case 'ski-features': {
            const pistes = buildPistes(build.features, model, build.style.pistes);
            const lifts = buildLifts(build.features, model, build.style.lifts);
            return layerGeometry({
                lines: [pistes.outlines, pistes.centerLines, lifts.lines],
                surfaces: pistes.surfaces,
                solids: [lifts.pylons],
            });
        }
        case 'buildings':
            return layerGeometry({
                solids: [buildBuildingBlocks(build.buildings, model, build.style.buildings, build.style.lifts.cableHeight)],
            });
        case 'forest':
            return layerGeometry({ solids: [buildForest(build.landCover, build.clearings, model, build.style)] });
        case 'rocks':
            return layerGeometry({
                solids: [
                    buildBoulders(build.landCover, model, build.style.rocks),
                    buildCliffFaces(build.cliffs, model, build.style.cliffs),
                ],
            });
        case 'trees':
            return layerGeometry({ solids: [buildTrees(build.trees, model, build.style.trees)] });
        case 'avalanche-barriers':
            return layerGeometry({ solids: [buildAvalancheBarrierWalls(build.barriers, model, build.style.avalancheBarriers)] });
    }
}
