import { bandShape } from './band-polygon';
import { type DrapedSurface, DrapedSurfaceBuilder, addDrapedPolygon, groupRings, openRing } from './draped-surface';
import { type FeatureLayer, SegmentBuilder, clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import type { LandCoverFeature, WaterwayKind } from './land-cover';
import { LocalProjection } from './local-projection';
import { region, simplifyPolyline } from './polygon-2d';
import type { HexColor, StreamStyle } from './rendering-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** How to draw water: the colour of water areas, colour and width (metres) of each waterway kind, height above ground. */
export interface WaterPaint {
    areaColor: HexColor;
    waterways: Partial<Record<WaterwayKind, { color: HexColor; width: number }>>;
    offset: number;
}

/**
 * Water areas with their real shape and waterways as bands of their width, as one opaque surface draped on the
 * terrain: sharp at any zoom, independent of the land-cover texture. Waterway lines are simplified to half their
 * width first; kinds without paint are left out.
 */
export function buildWater(features: readonly LandCoverFeature[], model: TerrainModel, paint: WaterPaint): DrapedSurface {
    const projection = new LocalProjection(model.origin);
    const water = new DrapedSurfaceBuilder();
    for (const feature of features) {
        if (feature.type === 'area') {
            if (feature.kind !== 'water') continue;
            const rings = feature.rings.map((ring) => openRing(project(ring, projection))).filter((ring) => ring.length >= 3);
            for (const polygon of groupRings(rings)) addDrapedPolygon(water, polygon, model, paint.offset, paint.areaColor);
            continue;
        }
        const waterway = paint.waterways[feature.kind];
        if (!waterway) continue;
        for (const piece of clipToBounds(project(feature.line, projection), model.bounds)) {
            // thinned to half the width: the band hides the detail, and its cost grows with the points
            for (const fill of bandShape(simplifyPolyline(piece, waterway.width / 2), waterway.width).fills) {
                addDrapedPolygon(water, region(fill), model, paint.offset, waterway.color);
            }
        }
    }
    return water.build(1);
}

/**
 * Streams as lines of constant screen width (`style.width` CSS pixels, `style.opacity`) on the terrain: many small features of little
 * visual weight, so they are not widened into surfaces (ADR-0025), and hidden when zoomed out beyond
 * `style.maxViewDistance`. The lines are sampled at the terrain spacing and
 * lie `style.offset` above it.
 */
export function buildStreamLines(features: readonly LandCoverFeature[], model: TerrainModel, style: StreamStyle): FeatureLayer {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const lines = new SegmentBuilder(style.width, style.opacity);
    for (const feature of features) {
        if (feature.type !== 'line' || feature.kind !== 'stream') continue;
        for (const piece of clipToBounds(project(feature.line, projection), model.bounds)) {
            const points = densify(piece, spacing).map((p) => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + style.offset, z: p.z }));
            lines.addPolyline(points, style.color);
        }
    }
    return { ...lines.build(), maxViewDistance: style.maxViewDistance };
}
