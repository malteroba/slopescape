import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import type { BBox } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';

export interface RegionLoaderOptions {
    maxGridSize?: number;
    verticalExaggeration?: number;
}

export interface RegionLoaderDependencies {
    terrain: TerrainRepository;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
    painter: Pick<SurfacePainter, 'paint'>;
}

/** Tells whether a region selection is still the latest one. */
export type SelectionTicket = () => boolean;

/**
 * Loads the terrain of a region, shows it and paints its surface. Shared by all ways to select a region;
 * only the latest selection (see `begin`) is shown, results of superseded ones are dropped.
 */
export class RegionLoader {
    private readonly palette = new HypsometricPalette();
    private generation = 0;

    constructor(
        private readonly deps: RegionLoaderDependencies,
        private readonly options: RegionLoaderOptions = {}
    ) {}

    /** Starts a new selection; all earlier tickets become stale. */
    begin(): SelectionTicket {
        const generation = ++this.generation;
        return () => generation === this.generation;
    }

    async load(bbox: BBox, isCurrent: SelectionTicket = this.begin()): Promise<void> {
        const { terrain, renderer, status, attributions, state, painter } = this.deps;
        status.showLoading('terrain');
        try {
            const { grid, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            if (!isCurrent()) return;
            const model = buildTerrainModel(grid, this.palette, this.options.verticalExaggeration);
            const initialView = initialViewFor(model);
            state.setTerrain({ bbox, model, initialView, attribution });
            renderer.showTerrain(model, initialView);
            attributions.showAttributions([attribution]);
            status.hide();
        } catch (error) {
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        }
        // the terrain is already visible with elevation colours while the texture loads
        await painter.paint();
    }
}
