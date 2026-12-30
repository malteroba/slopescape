import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCover, LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { BBox } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { GroundRelief } from '@/domain/terrain/ground-relief';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { type ForestAisle, type ForestAisleStyle, type ForestClearings, forestAisles } from './forest-aisles';
import { groundCover } from './ground-cover';
import { type LandCoverDrawing, landCoverDrawing, landCoverProjection } from './land-cover-drawing';
import { facetChannels, groundFacets, groundVertices } from './land-cover-ground';
import { steepGround } from './steep-ground';

/** What the surface of a terrain with land cover is drawn from: plain data, so it can be drawn in another thread. */
export interface LandCoverSurfaceInput {
    bbox: BBox;
    landCover: LandCover;
    /** Cut the same aisles into the forests as into the forest canopy. */
    clearings: ForestClearings;
    /** The ground along them is rock. */
    cliffs: readonly Cliff[];
    style: LandCoverSurfaceStyle;
    aisleStyle: ForestAisleStyle;
    /** Longest side of the drawing in pixels. */
    maxSize: number;
}

export interface LandCoverSurface {
    drawing: LandCoverDrawing;
    /** The ground below the drawing, sRGB 0–1: per triangle of a low-poly terrain, per vertex of the full grid. */
    groundColors: Float32Array;
}

/** The ground of a low-poly terrain without land cover, sRGB 0–1 per triangle (ADR-0024). */
export function bareGround(model: TerrainModel, style: LandCoverSurfaceStyle, relief?: GroundRelief): Float32Array {
    return facetChannels(groundFacets(model, style, undefined, relief));
}

/**
 * The OSM land cover of a region (FR-FEAT-009) over the ground derived from the terrain (elevation tint, rock on steep
 * slopes). The ground is colours of the mesh, refined by the mapped rock, scree and grassland (ADR-0024, ADR-0042); the
 * rest is drawn as an image of the kinds, whose edges the renderer sharpens (ADR-0050).
 */
export function landCoverSurface(
    { bbox, landCover, clearings, cliffs, style, aisleStyle, maxSize }: LandCoverSurfaceInput,
    model: TerrainModel,
    relief?: GroundRelief
): LandCoverSurface {
    const projection = landCoverProjection(bbox);
    const origin = projection.toLocal(model.origin, 0);
    const steep = steepGround(model, aisleStyle.forest.maxSlopeDegrees, relief?.slopes).map((aisle) => shifted(aisle, origin));
    const aisles = [...forestAisles(clearings, projection, aisleStyle), ...steep];
    const drawing = landCoverDrawing(landCover, bbox, style, maxSize, aisles);
    const cover = groundCover(landCover.features, bbox, model.width, model.height, cliffs);
    const groundColors =
        model.surface === 'simplified' ? facetChannels(groundFacets(model, style, cover, relief)) : groundVertices(model, style, cover);
    return { drawing, groundColors };
}

/** The aisle in a frame in which the origin of its own frame lies at `origin`. */
function shifted(aisle: ForestAisle, origin: Point2): ForestAisle {
    const move = (points: readonly Point2[]): Point2[] => points.map(({ x, z }) => ({ x: x + origin.x, z: z + origin.z }));
    return aisle.type === 'area' ? { ...aisle, rings: aisle.rings.map(move) } : { ...aisle, line: move(aisle.line) };
}
