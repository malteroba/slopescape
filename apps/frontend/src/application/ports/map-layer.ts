import type { LoadingSubject } from '@/application/ports/status-view';
import type { RegionData } from '@/application/services/region-data';
import type { BBox } from '@/domain/geo';
import type { LayerBuild } from '@/domain/layer-build';
import type { ObjectCategory } from '@/domain/object-category';
import type { RunConvention } from '@/domain/ski-area';

/** The region being shown; `skiAreaId` is set when it was opened as a ski area. */
export interface RegionRequest {
    bbox: BBox;
    skiAreaId?: string;
    /** How the ski area colours its runs; European if missing. */
    runConvention?: RunConvention;
}

/** Data of one layer for one region, ready to be placed on the terrain by a `LayerGeometryBuilder`. */
export interface LoadedLayer {
    attribution: string;
    build: LayerBuild;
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
    /** Shown in the status while the layer loads and builds; only for layers that take long (e.g. the runs). */
    readonly loadingSubject?: LoadingSubject;
    /** The layer is neither loaded nor shown while this category is switched off (FR-FEAT-006); without one it always is. */
    readonly objectCategory?: ObjectCategory;
    /** Built before the layers that are not urgent (e.g. the runs), whatever its place in the drawing order. */
    readonly urgent?: boolean;
    /** Takes the layer's data from the region, or returns `undefined` if the layer has nothing for this kind of region. */
    load(data: RegionData): Promise<LoadedLayer> | undefined;
}
