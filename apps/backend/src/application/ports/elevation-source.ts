import type { BoundingBox } from '@/domain/bounding-box';
import type { ElevationGrid } from '@/domain/elevation-grid';
import type { GridSpec, NativeResolution } from '@/domain/grid-spec';

/**
 * An elevation model (ADR-0022). `GetTerrainUseCase` asks the configured sources in priority order and uses the
 * first one that covers the whole region; sources are never mixed within one region.
 */
export interface ElevationSource {
    /** Stable id, also the value of `ELEVATION_SOURCES` and of the terrain header's `source`. */
    readonly id: string;
    readonly attribution: string;
    /** Height reference of the values, e.g. `EGM2008`. */
    readonly verticalDatum: string;
    readonly nativeResolution: NativeResolution;

    /**
     * Elevations of every sample of `target` (whose bbox is `bbox`), or `undefined` if the source does not cover
     * every sample with valid data.
     */
    readRegion(bbox: BoundingBox, target: GridSpec): Promise<ElevationGrid | undefined>;
}
