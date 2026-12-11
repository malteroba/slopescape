import type { BBox } from '@/domain/geo';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';

/** The region being shown; `skiAreaId` is set when it was opened as a ski area. */
export interface RegionRequest {
    bbox: BBox;
    skiAreaId?: string;
}

/** Data of one layer for one region, ready to be placed on the terrain. */
export interface LoadedLayer {
    attribution: string;
    build(model: TerrainModel): LayerGeometry;
}

/**
 * Something drawn on top of the terrain (lifts and runs, buildings, …). Layers load independently and in parallel
 * with the terrain; a failing layer does not affect the others. Add one by implementing this interface and
 * registering it with the `RegionLoader` (see `specs/06-rendering.md`, "Map Layers").
 */
export interface MapLayer {
    /** Stable, unique key; the renderer replaces the geometry of a layer by it. */
    readonly id: string;
    /** Shown in error messages, e.g. "Buildings unavailable: …". */
    readonly title: string;
    /** Starts loading the layer's data, or returns `undefined` if the layer has nothing for this kind of region. */
    load(request: RegionRequest): Promise<LoadedLayer> | undefined;
}
