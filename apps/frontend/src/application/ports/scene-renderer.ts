import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

export interface SceneRenderer {
    /** Replaces the displayed terrain and moves the camera to `view`. */
    showTerrain(model: TerrainModel, view: ViewState): void;
    /** Moves the camera without changing the scene content. */
    setView(view: ViewState): void;
}
