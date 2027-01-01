import type { AttributionView } from '@/application/ports/attribution-view';
import type { SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { SurfaceBuilder } from '@/application/ports/surface-builder';
import type { TextureRepository } from '@/application/ports/texture-repository';
import { logDuration } from '@/application/services/log-duration';
import type { TemperatureLayer } from '@/application/services/temperature-layer';
import type { CurrentTerrain, ViewerState } from '@/application/services/viewer-state';
import { type Attributions, NO_ATTRIBUTIONS } from '@/domain/legal/attributions';
import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { ForestAisleStyle } from '@/domain/map-features/forest-aisles';
import { snowCover } from '@/domain/map-features/snow';
import { type RemoteTextureStyle, isRemoteTexture, showsLandCover } from '@/domain/settings/texture-mode';
import { DEFAULT_RENDERING_STYLE, landCoverSurfaceStyle } from '@/domain/style/rendering-style';
import { type SlopePalette, slopeColors } from '@/domain/style/slope';

export interface SurfacePainterDependencies {
    textures: TextureRepository;
    /** Draws the land cover and the ground, e.g. in a worker. */
    surfaces: SurfaceBuilder;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
    /** Follows the texture mode over the land cover (FR-TEX-008). */
    temperature?: Pick<TemperatureLayer, 'update'>;
}

export interface SurfacePainterOptions {
    /** Longest side of the land-cover texture drawn in the browser, and of the backend textures unless set below. */
    maxTextureSize?: number;
    /** Longest side of the textures from the backend (aerial, OpenTopoMap); defaults to `maxTextureSize`. */
    maxRemoteTextureSize?: number;
    /** Defaults to the slope colours of the default rendering style. */
    slopePalette?: SlopePalette;
    /** Defaults to the land-cover colours of the default rendering style. */
    landCoverStyle?: LandCoverSurfaceStyle;
    /** Widths of the forest aisles and the snow on the forests; defaults to the default rendering style, like the forest canopy. */
    forestAisleStyle?: ForestAisleStyle;
}

const DEFAULT_MAX_TEXTURE_SIZE = 4096;

interface PaintedSurface {
    appearance: Extract<SurfaceAppearance, { kind: 'image' | 'land-cover' }>;
    attributions: Attributions;
}

/**
 * Applies the selected texture mode to the current terrain. Used whenever the terrain or the mode changes;
 * results of superseded requests are dropped, so the last call always wins.
 */
export class SurfacePainter {
    private generation = 0;
    /** Aborts what the latest paint still waits for. */
    private painting: AbortController | undefined;
    /** The terrain painted last, and whether it shows its elevation colours (a new terrain starts with them) or the land cover. */
    private painted: { terrain: CurrentTerrain; elevation: boolean; landCover: boolean } | undefined;

    constructor(
        private readonly deps: SurfacePainterDependencies,
        private readonly options: SurfacePainterOptions = {}
    ) {}

    async paint(): Promise<void> {
        const { renderer, status, attributions, state, temperature } = this.deps;
        const terrain = state.terrain;
        if (!terrain) return;
        void temperature?.update();
        const generation = ++this.generation;
        this.painting?.abort();
        const { signal } = (this.painting = new AbortController());
        const isCurrent = (): boolean => generation === this.generation && state.terrain === terrain;
        const mode = state.textureMode;
        if (this.painted?.terrain !== terrain) this.painted = { terrain, elevation: true, landCover: false };
        const painted = this.painted;
        const isLandCover = showsLandCover(mode);
        // still there under the temperatures
        if (isLandCover && painted.landCover) return;
        const setSurface = (surface: SurfaceAppearance): Promise<void> => {
            painted.elevation = surface.kind === 'vertex-colors' && surface.colors === terrain.model.colors;
            painted.landCover = surface.kind === 'land-cover';
            return renderer.setSurface(surface);
        };

        const paintMode = async (): Promise<void> => {
            if (!isLandCover && !isRemoteTexture(mode)) {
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
            if (isLandCover && !painted.elevation) await setSurface({ kind: 'vertex-colors', colors: terrain.model.colors });
            try {
                const painting = !isRemoteTexture(mode)
                    ? await this.landCover(terrain, signal, async (colors) => {
                          if (isCurrent()) await setSurface({ kind: 'facet-colors', colors });
                      })
                    : await this.remoteImage(terrain, mode);
                if (!isCurrent()) {
                    if (painting.appearance.kind === 'land-cover') painting.appearance.image.close();
                    return;
                }
                await setSurface(painting.appearance);
                if (!isCurrent()) return;
                state.setTextureAttributions(painting.attributions);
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

    private async remoteImage(terrain: CurrentTerrain, style: RemoteTextureStyle): Promise<PaintedSurface> {
        const maxSize = this.options.maxRemoteTextureSize ?? this.options.maxTextureSize;
        const { image, attributions } = await this.deps.textures.load(terrain.bbox, style, maxSize);
        return { appearance: { kind: 'image', image }, attributions };
    }

    /**
     * Draws the OSM land cover of the region in the browser (FR-FEAT-009) over the ground derived from the terrain. The
     * low-poly surface shows its bare ground until the land cover is loaded and drawn.
     */
    private async landCover(
        { bbox, data, model }: CurrentTerrain,
        signal: AbortSignal,
        showGround: (facetColors: Float32Array) => Promise<void>
    ): Promise<PaintedSurface> {
        const { surfaces } = this.deps;
        const style = this.options.landCoverStyle ?? landCoverSurfaceStyle(DEFAULT_RENDERING_STYLE);
        const drawLandCover = async (): Promise<PaintedSurface> => {
            const [landCover, clearings, cliffs] = await Promise.all([data.landCover(), data.forestClearings(), data.cliffsIfLoaded()]);
            const aisleStyle = this.options.forestAisleStyle ?? DEFAULT_RENDERING_STYLE;
            const input = {
                bbox,
                landCover,
                clearings,
                cliffs,
                style,
                aisleStyle,
                maxSize: this.options.maxTextureSize ?? DEFAULT_MAX_TEXTURE_SIZE,
            };
            const drawn = await surfaces.buildLandCover(input, model, { signal });
            return {
                appearance: {
                    kind: 'land-cover',
                    ...drawn,
                    colors: style.colors,
                    forestSnow: snowCover(aisleStyle.forest.snowCover, style.background),
                },
                attributions: { onMap: [landCover.attribution], about: [] },
            };
        };
        // only a placeholder: if it fails, the land cover reports the error
        const ground =
            model.surface === 'simplified'
                ? surfaces
                      .buildGround(model, style, { signal })
                      .then(showGround)
                      .catch(() => undefined)
                : undefined;
        try {
            return await drawLandCover();
        } finally {
            // never shown after the land cover, nor after the elevation colours that replace a failed one
            await ground;
        }
    }
}
