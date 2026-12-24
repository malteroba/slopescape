import type { LoadingSubject } from '@/application/ports/status-view';
import type { RegionData } from '@/application/services/region-data';
import type { LayerBuild } from '@/domain/layers/layer-build';
import type { ObjectCategory } from '@/domain/settings/object-category';

/** Data of one layer for one region, ready to be placed on the terrain by a `LayerGeometryBuilder`. */
export interface LoadedLayer {
    attribution: string;
    build: LayerBuild;
}

/** What a layer is built with besides the region's data. */
export type LayerSetting = 'units' | 'label-categories' | 'run-categories';

/**
 * Something drawn on top of the terrain (lifts and runs, buildings, …). Layers load independently and in parallel
 * with the terrain; a failing layer does not affect the others. Add one by implementing this interface and
 * listing it in `mapLayers` (see `specs/06-rendering.md`, "Map Layers").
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
    /** The settings `load` reads: the layer is built again when one of them changes. */
    readonly dependsOn?: readonly LayerSetting[];
    /** Built before the layers that are not urgent (e.g. the runs), whatever its place in the drawing order. */
    readonly urgent?: boolean;
    /** Takes the layer's data from the region, or returns `undefined` if the layer has nothing for this kind of region. */
    load(data: RegionData): Promise<LoadedLayer> | undefined;
}
