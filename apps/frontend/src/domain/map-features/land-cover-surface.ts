import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCover, LandCoverStyle } from '@/domain/map-data/land-cover';
import type { BBox } from '@/domain/shared/geo';
import type { GroundRelief } from '@/domain/terrain/ground-relief';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { type ForestAisleStyle, type ForestClearings, forestAisles } from './forest-aisles';
import { groundCover } from './ground-cover';
import { type LandCoverDrawing, landCoverDrawing, landCoverProjection } from './land-cover-drawing';
import { facetChannels, groundFacets, groundImage } from './land-cover-ground';

/** What the surface of a terrain with land cover is drawn from: plain data, so it can be drawn in another thread. */
export interface LandCoverSurfaceInput {
    bbox: BBox;
    landCover: LandCover;
    /** Cut the same aisles into the forests as into the forest canopy. */
    clearings: ForestClearings;
    cliffs?: readonly Cliff[];
    style: LandCoverStyle;
    aisleStyle: ForestAisleStyle;
    /** Longest side of the drawing in pixels. */
    maxSize: number;
}

export interface LandCoverSurface {
    drawing: LandCoverDrawing;
    /** Low-poly terrain: the ground below the transparent drawing, sRGB 0–1 per triangle. */
    facetColors?: Float32Array;
}

/** The ground of a low-poly terrain without land cover, sRGB 0–1 per triangle (ADR-0024). */
export function bareGround(model: TerrainModel, style: LandCoverStyle, relief?: GroundRelief): Float32Array {
    return facetChannels(groundFacets(model, style, undefined, relief));
}

/**
 * The OSM land cover of a region (FR-FEAT-009) over the ground derived from the terrain (elevation tint, rock on steep
 * slopes). The low-poly surface gets its ground as facet colours, refined by the mapped rock, scree and grassland, and
 * the rest is drawn transparent over it (ADR-0024, ADR-0042); on the full grid the ground is part of the drawing.
 */
export function landCoverSurface(
    { bbox, landCover, clearings, cliffs, style, aisleStyle, maxSize }: LandCoverSurfaceInput,
    model: TerrainModel,
    relief?: GroundRelief
): LandCoverSurface {
    const aisles = forestAisles(clearings, landCoverProjection(bbox), aisleStyle);
    const shapes = landCoverDrawing(landCover, bbox, style, maxSize, aisles);
    const cover = groundCover(landCover.features, bbox, model.width, model.height, cliffs);
    return model.surface === 'simplified'
        ? { drawing: { ...shapes, background: undefined }, facetColors: facetChannels(groundFacets(model, style, cover, relief)) }
        : { drawing: { ...shapes, ground: groundImage(model, style, cover) } };
}
