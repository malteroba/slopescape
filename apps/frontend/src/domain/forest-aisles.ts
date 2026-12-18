import type { Building } from './building';
import { buildingFootprint } from './building-blocks';
import type { Point2 } from './feature-layers';
import type { LocalProjection } from './local-projection';
import type { RenderingStyle } from './rendering-style';
import { type SkiFeature, isUndergroundLift } from './ski-feature';

/** Runs along natural terrain that do not cut aisles into forests. */
const NO_AISLE_USES = new Set(['skitour', 'hike']);

export interface ForestClearings {
    skiFeatures: readonly SkiFeature[];
    buildings: readonly Building[];
}

export type ForestAisleStyle = Pick<RenderingStyle, 'forest' | 'runs' | 'buildings'>;

/** Open ground cut into forests, in local metres: filled areas (even-odd) and bands of `halfWidthM` along lines. */
export type ForestAisle = { type: 'area'; rings: Point2[][] } | { type: 'band'; line: Point2[]; halfWidthM: number; closed: boolean };

/**
 * Aisles and clearings that lifts (except underground ones), runs (except ski tours, hikes and tunnels) and buildings cut
 * into forests. Shared by the forest canopy and the land-cover texture, so the ground under the gaps in the canopy is not
 * drawn as forest.
 */
export function forestAisles(clearings: ForestClearings, projection: LocalProjection, style: ForestAisleStyle): ForestAisle[] {
    const toLocal = (ring: readonly { lon: number; lat: number }[]): Point2[] =>
        ring.map((point) => {
            const { x, z } = projection.toLocal(point, 0);
            return { x, z };
        });
    const aisles: ForestAisle[] = [];
    for (const feature of clearings.skiFeatures) {
        const lines = feature.lines.map(toLocal);
        if (feature.kind === 'lift') {
            if (isUndergroundLift(feature)) continue;
            for (const line of lines) aisles.push({ type: 'band', line, halfWidthM: style.forest.liftClearingWidth / 2, closed: false });
        } else if (!feature.tunnel && (feature.uses.length === 0 || feature.uses.some((use) => !NO_AISLE_USES.has(use)))) {
            if (feature.isArea) aisles.push({ type: 'area', rings: lines });
            else for (const line of lines) aisles.push({ type: 'band', line, halfWidthM: style.runs.estimatedWidth / 2, closed: false });
        }
    }
    for (const building of clearings.buildings) {
        const footprint = buildingFootprint(building, projection, style.buildings);
        if (footprint.length < 3) continue;
        aisles.push({ type: 'area', rings: [footprint] });
        aisles.push({ type: 'band', line: footprint, halfWidthM: style.forest.buildingClearing, closed: true });
    }
    return aisles;
}
