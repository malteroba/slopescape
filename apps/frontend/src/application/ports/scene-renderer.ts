import type { FeatureLayer } from '@/domain/feature-layers';
import type { PisteSurface } from '@/domain/piste-surfaces';
import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

/** How the terrain surface is coloured. */
export type SurfaceAppearance = { kind: 'vertex-colors'; colors: Float32Array } | { kind: 'image'; image: Blob };

/** Lifts and runs of the current terrain. */
export interface FeatureScene {
    /** Lifts, run outlines and centre lines in the local frame. */
    lines: FeatureLayer[];
    /** Run surfaces lying on the terrain, drawn in this order. */
    surfaces: PisteSurface[];
}

export interface SceneRenderer {
    /** Replaces the displayed terrain (coloured with `model.colors`), removes all features and moves the camera to `view`. */
    showTerrain(model: TerrainModel, view: ViewState): void;
    /** Moves the camera without changing the scene content. */
    setView(view: ViewState): void;
    /** Changes the colouring of the current terrain surface; resolves once it is visible. */
    setSurface(appearance: SurfaceAppearance): Promise<void>;
    /** Shows lifts and runs on top of the current terrain, whatever its surface (FR-FEAT-003). */
    showFeatures(scene: FeatureScene): void;
}
