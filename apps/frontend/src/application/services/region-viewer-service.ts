import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import type { BBox } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';

export interface RegionViewerOptions {
    maxGridSize?: number;
    verticalExaggeration?: number;
}

export class RegionViewerService implements SelectRegionUseCase {
    private readonly palette = new HypsometricPalette();

    constructor(
        private readonly terrain: TerrainRepository,
        private readonly renderer: SceneRenderer,
        private readonly status: StatusView,
        private readonly options: RegionViewerOptions = {}
    ) {}

    async selectRegion(bbox: BBox): Promise<void> {
        this.status.showLoading();
        try {
            const { grid, attribution } = await this.terrain.load(bbox, this.options.maxGridSize);
            const model = buildTerrainModel(grid, this.palette, this.options.verticalExaggeration);
            this.renderer.showTerrain(model, initialViewFor(model));
            this.status.showAttributions([attribution]);
        } catch (error) {
            this.status.showError(error instanceof Error ? error.message : String(error));
        }
    }
}
