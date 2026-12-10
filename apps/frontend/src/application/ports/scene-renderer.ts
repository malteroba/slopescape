import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

export interface SceneRenderer {
    showTerrain(model: TerrainModel, view: ViewState): void;
}
