import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { ViewerState } from '@/application/services/viewer-state';
import type { BBox } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';

export interface SelectRegionOptions {
    maxGridSize?: number;
    verticalExaggeration?: number;
}

export interface SelectRegionDependencies {
    terrain: TerrainRepository;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
}

export class SelectRegionUseCase {
    private readonly palette = new HypsometricPalette();

    constructor(
        private readonly deps: SelectRegionDependencies,
        private readonly options: SelectRegionOptions = {}
    ) {}

    async execute(bbox: BBox): Promise<void> {
        const { terrain, renderer, status, attributions, state } = this.deps;
        status.showLoading();
        try {
            const { grid, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            const model = buildTerrainModel(grid, this.palette, this.options.verticalExaggeration);
            const view = initialViewFor(model);
            state.setTerrain(model, view);
            renderer.showTerrain(model, view);
            attributions.showAttributions([attribution]);
            status.hide();
        } catch (error) {
            status.showError(error instanceof Error ? error.message : String(error));
        }
    }
}
