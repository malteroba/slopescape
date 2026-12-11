import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TextureRepository } from '@/application/ports/texture-repository';
import type { ViewerState } from '@/application/services/viewer-state';
import type { SlopeClass } from '@/domain/rendering-style';
import { slopeColors } from '@/domain/slope';
import { isRemoteTexture } from '@/domain/texture-mode';

export interface SurfacePainterDependencies {
    textures: TextureRepository;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
}

export interface SurfacePainterOptions {
    maxTextureSize?: number;
    /** Defaults to the classes of the default rendering style. */
    slopeColors?: readonly SlopeClass[];
}

/**
 * Applies the selected texture mode to the current terrain. Used whenever the terrain or the mode changes;
 * results of superseded requests are dropped, so the last call always wins.
 */
export class SurfacePainter {
    private generation = 0;

    constructor(
        private readonly deps: SurfacePainterDependencies,
        private readonly options: SurfacePainterOptions = {}
    ) {}

    async paint(): Promise<void> {
        const { renderer, status, attributions, state, textures } = this.deps;
        const terrain = state.terrain;
        if (!terrain) return;
        const generation = ++this.generation;
        const isCurrent = (): boolean => generation === this.generation && state.terrain === terrain;
        const mode = state.textureMode;

        if (!isRemoteTexture(mode)) {
            const colors = mode === 'slope' ? slopeColors(terrain.model, this.options.slopeColors) : terrain.model.colors;
            await renderer.setSurface({ kind: 'vertex-colors', colors });
            state.setTextureAttributions([]);
            attributions.showAttributions(state.attributions);
            status.hide();
            return;
        }

        status.showLoading('texture');
        try {
            const texture = await textures.load(terrain.bbox, mode, this.options.maxTextureSize);
            if (!isCurrent()) return;
            await renderer.setSurface({ kind: 'image', image: texture.image });
            if (!isCurrent()) return;
            state.setTextureAttributions(texture.attributions);
            attributions.showAttributions(state.attributions);
            status.hide();
        } catch (error) {
            if (!isCurrent()) return;
            await renderer.setSurface({ kind: 'vertex-colors', colors: terrain.model.colors });
            state.setTextureAttributions([]);
            attributions.showAttributions(state.attributions);
            status.showError(`Texture unavailable: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
