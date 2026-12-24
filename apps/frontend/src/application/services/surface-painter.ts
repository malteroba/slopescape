import type { AttributionView } from '@/application/ports/attribution-view';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TextureRepository } from '@/application/ports/texture-repository';
import { logDuration } from '@/application/services/log-duration';
import type { CurrentTerrain, ViewerState } from '@/application/services/viewer-state';
import { type Attributions, NO_ATTRIBUTIONS } from '@/domain/attributions';
import { type ForestAisleStyle, forestAisles } from '@/domain/forest-aisles';
import { groundCover } from '@/domain/ground-cover';
import { groundRelief } from '@/domain/ground-relief';
import { type LandCoverStyle, landCoverDrawing, landCoverProjection } from '@/domain/land-cover';
import { facetChannels, groundFacets, groundImage } from '@/domain/land-cover-ground';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import { type SlopePalette, slopeColors } from '@/domain/slope';
import { type RemoteTextureStyle, isRemoteTexture } from '@/domain/texture-mode';

export interface SurfacePainterDependencies {
    textures: TextureRepository;
    rasterizer: LandCoverRasterizer;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
}

export interface SurfacePainterOptions {
    /** Longest side of the land-cover texture drawn in the browser, and of the backend textures unless set below. */
    maxTextureSize?: number;
    /** Longest side of the textures from the backend (aerial, OpenTopoMap); defaults to `maxTextureSize`. */
    maxRemoteTextureSize?: number;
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
    attributions: Attributions;
    /** Ground below a transparent image, one colour per terrain triangle. */
    facetColors?: Float32Array;
}

/**
 * Applies the selected texture mode to the current terrain. Used whenever the terrain or the mode changes;
 * results of superseded requests are dropped, so the last call always wins.
 */
export class SurfacePainter {
    private generation = 0;
    /** The terrain painted last, and whether it shows its elevation colours (a new terrain starts with them). */
    private painted: { terrain: CurrentTerrain; elevation: boolean } | undefined;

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
        if (this.painted?.terrain !== terrain) this.painted = { terrain, elevation: true };
        const painted = this.painted;
        const setSurface = (surface: SurfaceAppearance): Promise<void> => {
            painted.elevation = surface.kind === 'vertex-colors' && surface.colors === terrain.model.colors;
            return renderer.setSurface(surface);
        };

        const paintMode = async (): Promise<void> => {
            if (mode !== 'landcover' && !isRemoteTexture(mode)) {
                const colors =
                    mode === 'slope'
                        ? logDuration('Slope colours computed', () => slopeColors(terrain.model, this.options.slopePalette))
                        : terrain.model.colors;
                await setSurface({ kind: 'vertex-colors', colors });
                state.setTextureAttributions(NO_ATTRIBUTIONS);
                attributions.showAttributions(state.attributions);
                return;
            }

            // the elevation colours are the placeholder while the land cover is drawn (instead of e.g. the slope colours)
            if (mode === 'landcover' && !painted.elevation) await setSurface({ kind: 'vertex-colors', colors: terrain.model.colors });
            try {
                const texture =
                    mode === 'landcover'
                        ? await this.landCoverImage(terrain, async (colors) => {
                              if (isCurrent()) await setSurface({ kind: 'facet-colors', colors });
                          })
                        : await this.remoteImage(terrain, mode);
                if (!isCurrent()) {
                    if (!(texture.image instanceof Blob)) texture.image.close();
                    return;
                }
                await setSurface(
                    texture.facetColors
                        ? { kind: 'image', image: texture.image, facetColors: texture.facetColors }
                        : { kind: 'image', image: texture.image }
                );
                if (!isCurrent()) return;
                state.setTextureAttributions(texture.attributions);
                attributions.showAttributions(state.attributions);
            } catch (error) {
                if (!isCurrent()) return;
                await setSurface({ kind: 'vertex-colors', colors: terrain.model.colors });
                state.setTextureAttributions(NO_ATTRIBUTIONS);
                attributions.showAttributions(state.attributions);
                status.showError(`Texture unavailable: ${error instanceof Error ? error.message : String(error)}`);
            }
        };

        // also for the vertex colours, so a texture error of the previous mode goes
        status.showLoading('texture');
        try {
            await paintMode();
        } finally {
            status.done('texture');
        }
    }

    private remoteImage(terrain: CurrentTerrain, style: RemoteTextureStyle): Promise<SurfaceImage> {
        return this.deps.textures.load(terrain.bbox, style, this.options.maxRemoteTextureSize ?? this.options.maxTextureSize);
    }

    /**
     * Draws the OSM land cover of the region in the browser (FR-FEAT-009) over the ground derived from the terrain
     * (elevation tint, rock on steep slopes), with the same aisles in the forests as the forest canopy.
     */
    private async landCoverImage(
        { bbox, data, model }: CurrentTerrain,
        showGround: (facetColors: Float32Array) => Promise<void>
    ): Promise<SurfaceImage> {
        const style = this.options.landCoverStyle ?? DEFAULT_RENDERING_STYLE.landCover;
        // the low-poly surface gets its ground as facet colours of the mesh, shown before the land cover is loaded and
        // refined by the mapped rock, scree and grassland; the rest is drawn transparent over it (ADR-0024, ADR-0042)
        const relief = model.surface === 'simplified' ? logDuration('Ground relief computed', () => groundRelief(model)) : undefined;
        if (relief) await showGround(logDuration('Ground computed', () => facetChannels(groundFacets(model, style, undefined, relief))));
        const [landCover, clearings] = await Promise.all([data.landCover(), data.forestClearings()]);
        const aisles = forestAisles(clearings, landCoverProjection(bbox), this.options.forestAisleStyle ?? DEFAULT_RENDERING_STYLE);
        const shapes = logDuration('Land cover drawing built', () =>
            landCoverDrawing(landCover, bbox, style, this.options.maxTextureSize ?? DEFAULT_MAX_TEXTURE_SIZE, aisles)
        );
        const cover = logDuration('Mapped ground computed', () => groundCover(landCover.features, bbox, model.width, model.height));
        const facetColors =
            relief && logDuration('Land cover ground computed', () => facetChannels(groundFacets(model, style, cover, relief)));
        const drawing = facetColors
            ? { ...shapes, background: undefined }
            : { ...shapes, ground: logDuration('Land cover ground computed', () => groundImage(model, style, cover)) };
        const image = await logDuration('Land cover texture rasterized', () => this.deps.rasterizer.rasterize(drawing));
        return facetColors
            ? { image, attributions: { onMap: [landCover.attribution], about: [] }, facetColors }
            : { image, attributions: { onMap: [landCover.attribution], about: [] } };
    }
}
