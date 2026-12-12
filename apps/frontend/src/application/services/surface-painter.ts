import type { AttributionView } from '@/application/ports/attribution-view';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TextureRepository } from '@/application/ports/texture-repository';
import type { ForestClearingsLoader } from '@/application/services/forest-clearings-loader';
import type { CurrentTerrain, ViewerState } from '@/application/services/viewer-state';
import { type ForestAisleStyle, forestAisles } from '@/domain/forest-aisles';
import { type LandCoverStyle, landCoverDrawing, landCoverProjection } from '@/domain/land-cover';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import { type SlopePalette, slopeColors } from '@/domain/slope';
import { type RemoteTextureStyle, isRemoteTexture } from '@/domain/texture-mode';

export interface SurfacePainterDependencies {
    textures: TextureRepository;
    landCover: LandCoverRepository;
    /** Lifts, runs and buildings cut aisles into the forests of the land-cover texture. */
    forestClearings: Pick<ForestClearingsLoader, 'load'>;
    rasterizer: LandCoverRasterizer;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
}

export interface SurfacePainterOptions {
    maxTextureSize?: number;
    /** Defaults to the slope colours of the default rendering style. */
    slopePalette?: SlopePalette;
    /** Defaults to the land-cover colours of the default rendering style. */
    landCoverStyle?: LandCoverStyle;
    /** Widths of the forest aisles; defaults to the default rendering style, like the forest canopy. */
    forestAisleStyle?: ForestAisleStyle;
}

const DEFAULT_MAX_TEXTURE_SIZE = 4096;

interface SurfaceImage {
    image: Blob | ImageBitmap;
    attributions: string[];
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
        const { renderer, status, attributions, state } = this.deps;
        const terrain = state.terrain;
        if (!terrain) return;
        const generation = ++this.generation;
        const isCurrent = (): boolean => generation === this.generation && state.terrain === terrain;
        const mode = state.textureMode;

        if (mode !== 'landcover' && !isRemoteTexture(mode)) {
            const colors = mode === 'slope' ? slopeColors(terrain.model, this.options.slopePalette) : terrain.model.colors;
            await renderer.setSurface({ kind: 'vertex-colors', colors });
            state.setTextureAttributions([]);
            attributions.showAttributions(state.attributions);
            status.hide();
            return;
        }

        status.showLoading('texture');
        try {
            const texture = mode === 'landcover' ? await this.landCoverImage(terrain) : await this.remoteImage(terrain, mode);
            if (!isCurrent()) {
                if (!(texture.image instanceof Blob)) texture.image.close();
                return;
            }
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

    private remoteImage(terrain: CurrentTerrain, style: RemoteTextureStyle): Promise<SurfaceImage> {
        return this.deps.textures.load(terrain.bbox, style, this.options.maxTextureSize);
    }

    /**
     * Draws the OSM land cover of the region in the browser (FR-FEAT-009), with the same aisles in the forests as
     * the forest canopy.
     */
    private async landCoverImage({ bbox, skiAreaId }: CurrentTerrain): Promise<SurfaceImage> {
        const [landCover, clearings] = await Promise.all([
            this.deps.landCover.load(bbox),
            this.deps.forestClearings.load({ bbox, ...(skiAreaId !== undefined && { skiAreaId }) }),
        ]);
        const style = this.options.landCoverStyle ?? DEFAULT_RENDERING_STYLE.landCover;
        const aisles = forestAisles(clearings, landCoverProjection(bbox), this.options.forestAisleStyle ?? DEFAULT_RENDERING_STYLE);
        const drawing = landCoverDrawing(landCover, bbox, style, this.options.maxTextureSize ?? DEFAULT_MAX_TEXTURE_SIZE, aisles);
        return { image: await this.deps.rasterizer.rasterize(drawing), attributions: [landCover.attribution] };
    }
}
