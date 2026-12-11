import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import { buildFeatureLayers } from '@/domain/feature-layers';
import type { BBox } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildPistes } from '@/domain/piste-surfaces';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import type { SkiAreaFeatures } from '@/domain/ski-feature';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';

export interface RegionLoaderOptions {
    maxGridSize?: number;
    style?: RenderingStyle;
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
    private readonly style: RenderingStyle;
    private generation = 0;

    constructor(
        private readonly deps: RegionLoaderDependencies,
        private readonly options: RegionLoaderOptions = {}
    ) {
        this.style = options.style ?? DEFAULT_RENDERING_STYLE;
    }

    /** Starts a new selection; all earlier tickets become stale. */
    begin(): SelectionTicket {
        const generation = ++this.generation;
        return () => generation === this.generation;
    }

    /**
     * @param features lifts and runs to show on the terrain once both are loaded; requested by the caller so that
     * they load in parallel with the terrain.
     */
    async load(bbox: BBox, isCurrent: SelectionTicket = this.begin(), features?: Promise<SkiAreaFeatures>): Promise<void> {
        const { terrain, renderer, status, attributions, state, painter } = this.deps;
        // settle early so a failed terrain request does not leave an unhandled rejection behind
        const settledFeatures = features?.then(
            (value) => ({ value }),
            (error: unknown) => ({ error })
        );
        status.showLoading('terrain');
        let model: TerrainModel;
        try {
            const { grid, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            if (!isCurrent()) return;
            model = buildTerrainModel(grid, this.palette, this.style.terrain.verticalExaggeration);
            const initialView = initialViewFor(model);
            state.setTerrain({ bbox, model, initialView, attribution });
            renderer.showTerrain(model, initialView);
            attributions.showAttributions(state.attributions);
            status.hide();
        } catch (error) {
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        }
        // the terrain is already visible with elevation colours while the texture and features load
        await Promise.all([painter.paint(), settledFeatures && this.showFeatures(settledFeatures, model, isCurrent)]);
    }

    private async showFeatures(
        features: Promise<{ value: SkiAreaFeatures } | { error: unknown }>,
        model: TerrainModel,
        isCurrent: SelectionTicket
    ): Promise<void> {
        const { renderer, status, attributions, state } = this.deps;
        const result = await features;
        if (!isCurrent()) return;
        if ('error' in result) {
            const { error } = result;
            status.showError(`Lifts and runs unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return;
        }
        const { features: skiFeatures } = result.value;
        const pistes = buildPistes(skiFeatures, model, this.style.pistes);
        renderer.showFeatures({
            lines: [pistes.outlines, pistes.centerLines, ...buildFeatureLayers(skiFeatures, model, this.style.lifts)],
            surfaces: pistes.surfaces,
        });
        state.setFeatureAttributions([result.value.attribution]);
        attributions.showAttributions(state.attributions);
    }
}
