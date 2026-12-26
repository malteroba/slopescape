import { bandShape } from '@/domain/geometry/band-polygon';
import { type FeatureLayer, SegmentBuilder } from '@/domain/geometry/line-segments';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { type Region, outsideRegions, region, simplifyPolyline } from '@/domain/geometry/polygon-2d';
import { clipToBounds, densify, project } from '@/domain/geometry/polyline';
import type { Dam } from '@/domain/map-data/dam';
import type { LandCoverFeature, WaterwayKind } from '@/domain/map-data/land-cover';
import { type DamShore, layDamShores } from '@/domain/map-features/dam-shores';
import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import type { DamStyle, StreamStyle } from '@/domain/style/rendering-style';
import { type DrapedSurface, DrapedSurfaceBuilder, addDrapedPolygon, groupRings, openRing } from '@/domain/terrain/draped-surface';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** How to draw water: the colour of water areas, colour and width (metres) of each waterway kind, height above ground. */
export interface WaterPaint {
    areaColor: HexColor;
    waterways: Partial<Record<WaterwayKind, { color: HexColor; width: number }>>;
    offset: number;
}

/**
 * Water areas with their real shape and waterways as bands of their width, as one opaque surface draped on the
 * terrain: sharp at any zoom, independent of the land-cover texture. Waterway lines are simplified to half their
 * width first; kinds without paint are left out. The water areas come first: the renderer draws each pixel of a
 * surface only once, so a river mapped through a lake does not show in it. For the same reason the `shores` of dams, which lie
 * over the lake where the terrain falls towards the wall, come before both.
 */
export function buildWater(
    features: readonly LandCoverFeature[],
    model: TerrainModel,
    paint: WaterPaint,
    shores: readonly DamShore[] = []
): DrapedSurface {
    const projection = new LocalProjection(model.origin);
    const water = new DrapedSurfaceBuilder();
    for (const { corners, isWater } of shores) {
        if (!isWater) continue;
        const [a, b, c, d] = corners.map(({ x, y, z }) => ({ x, y: y + paint.offset, z })) as [Vec3, Vec3, Vec3, Vec3];
        water.addTriangle(a, b, c, paint.areaColor);
        water.addTriangle(a, c, d, paint.areaColor);
    }
    for (const area of waterAreas(features, projection)) addDrapedPolygon(water, area, model, paint.offset, paint.areaColor);
    for (const feature of features) {
        if (feature.type !== 'line') continue;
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

/** The shores of `dams` at the water areas among `features`. */
export function damShores(dams: readonly Dam[], features: readonly LandCoverFeature[], model: TerrainModel, style: DamStyle): DamShore[] {
    return dams.length === 0 ? [] : layDamShores(dams, waterAreas(features, new LocalProjection(model.origin)), model, style);
}

/** The water areas among `features` as polygons with holes, in local metres. */
function waterAreas(features: readonly LandCoverFeature[], projection: LocalProjection): Region[] {
    return features.flatMap((feature) =>
        feature.type === 'area' && feature.kind === 'water'
            ? groupRings(feature.rings.map((ring) => openRing(project(ring, projection))).filter((ring) => ring.length >= 3))
            : []
    );
}

/**
 * Streams as lines of constant screen width (`style.width` CSS pixels, `style.opacity`) on the terrain: many small features of little
 * visual weight, so they are not widened into surfaces (ADR-0025), and hidden when zoomed out beyond
 * `style.maxViewDistance`. The lines are sampled at the terrain spacing and
 * lie `style.offset` above it. Parts inside the water areas among `features` are left out, so no line runs through a
 * lake.
 */
export function buildStreamLines(features: readonly LandCoverFeature[], model: TerrainModel, style: StreamStyle): FeatureLayer {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const lines = new SegmentBuilder(style.width, style.opacity, { onTerrain: true });
    const areas = waterAreas(features, projection);
    for (const feature of features) {
        if (feature.type !== 'line' || feature.kind !== 'stream') continue;
        const pieces = clipToBounds(project(feature.line, projection), model.bounds);
        for (const piece of pieces.flatMap((inBounds) => outsideRegions(inBounds, areas))) {
            const points = densify(piece, spacing).map((p) => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + style.offset, z: p.z }));
            lines.addPolyline(points, style.color);
        }
    }
    return { ...lines.build(), maxViewDistance: style.maxViewDistance };
}
