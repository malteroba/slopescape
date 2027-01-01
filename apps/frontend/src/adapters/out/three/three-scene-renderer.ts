import { DirectionalLight, type Fog, HemisphereLight, Scene, WebGLRenderer } from 'three';
import type { FeatureSelectListener, SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { FoundPlace } from '@/domain/map-search/map-search';
import type { AirTemperature } from '@/domain/ski-areas/weather';
import { DEFAULT_RENDERING_STYLE, type LabelStyle } from '@/domain/style/rendering-style';
import { type TerrainLight, sunDirection } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { VisibleArea } from '@/domain/view/centre-view';
import { hazeFor } from '@/domain/view/haze';
import type { ViewState } from '@/domain/view/view-state';
import { CameraRig } from './camera-rig';
import { FeatureSelection } from './feature-selection';
import { createHaze, updateHaze } from './haze-shading';
import { HtmlLabelView } from './html-label-view';
import { LayerObjects } from './layer-objects';
import { LiftTraffic } from './lift-traffic';
import { RenderStats } from './render-stats';
import { TemperatureUniforms } from './temperature-shading';
import { type TerrainLightStrength, TerrainLightUniforms } from './terrain-light-shading';
import { TerrainSurface } from './terrain-surface';

/** Colour of the haze, that of the sky behind the mountains (`--sky` in `styles/base.css`), slightly paler. */
const HAZE_COLOR = 0xb4cce6;
const DARK_HAZE_COLOR = 0x4f6c89;
/** Cool light from the sky, warm light bounced from the ground. */
const SKY_LIGHT = 0xd6e4ff;
const GROUND_LIGHT = 0x7a6b58;
const HEMISPHERE_INTENSITY = 1;
/** Warm sunlight; strong enough that level ground does not look grey under the low sun. */
const SUN_COLOR = 0xfff0dc;
const SUN_INTENSITY = 3.8;
const DEFAULT_MAX_PIXEL_RATIO = 2;
/** Pixel ratio while the camera moves; the full one returns when it comes to rest. */
const MOVING_PIXEL_RATIO = 1;
/** Caps a frame's time step so a stalled tab does not jump the camera. */
const MAX_FRAME_SECONDS = 0.1;
/** Shortest time between two frames while only lift vehicles move: about 30 per second, whatever the display does. */
const TRAFFIC_FRAME_MS = 30;

/**
 * Shows the scene with three.js. Holds the parts of it together and renders them; what is in the scene and what moves the
 * camera is up to them: `TerrainSurface`, `LayerObjects`, `FeatureSelection`, `HtmlLabelView` and `CameraRig`.
 */
export class ThreeSceneRenderer implements SceneRenderer {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly haze: Fog;
    private readonly rig: CameraRig;
    private readonly terrain: TerrainSurface;
    private readonly temperature = new TemperatureUniforms();
    private readonly layers: LayerObjects;
    private readonly traffic: LiftTraffic;
    private readonly labelView: HtmlLabelView;
    private readonly selection: FeatureSelection;
    private readonly stats: RenderStats;
    private readonly viewListeners: ((view: ViewState) => void)[] = [];
    private readonly renderListeners: ((view: ViewState | undefined) => void)[] = [];
    private lastFrameTime: number | undefined;
    private lastRenderTime = 0;
    /** The camera moved since the last view change was reported. */
    private viewMoved = false;
    private maxPixelRatio: number;
    private readonly liftsMove: () => boolean;
    private readonly darkSky: () => boolean;

    /** Longest texture side the GPU accepts (WebGL2 guarantees 4096). */
    get maxTextureSize(): number {
        return this.renderer.capabilities.maxTextureSize;
    }

    /**
     * `statsContainer`: shows frame rate, draw calls, triangles and memory there while `showStats` says so (FR-SET-007).
     * `reducedMotion`: asked before every animation (FR-SET-003).
     * `liftsMove`: asked with every frame whether chairs and cabins move (FR-FEAT-023); never with reduced motion.
     * `darkSky`: asked with every frame whether the haze has the colour of the dark sky (FR-SET-006).
     * `centreIn`: the part of the canvas to centre the selected flag in (FR-CAM-009); undefined: the view stays.
     */
    constructor(
        private readonly container: HTMLElement,
        options: {
            statsContainer?: HTMLElement;
            showStats?: () => boolean;
            creaseAngleDegrees?: number;
            /** How calmly gentle ground is shaded (ADR-0052). */
            calmShare?: number;
            /** Strength of the baked cast shadows and sky occlusion (ADR-0040). */
            lightStrength?: TerrainLightStrength;
            /** Compass direction of the sun, the same as in the baked light. */
            sunAzimuthDegrees?: number;
            labels?: LabelStyle;
            maxPixelRatio?: number;
            reducedMotion?: () => boolean;
            liftsMove?: () => boolean;
            darkSky?: () => boolean;
            centreIn?: () => VisibleArea | undefined;
        } = {}
    ) {
        this.maxPixelRatio = options.maxPixelRatio ?? DEFAULT_MAX_PIXEL_RATIO;
        const reducedMotion = options.reducedMotion ?? ((): boolean => false);
        const liftsMove = options.liftsMove ?? ((): boolean => false);
        this.liftsMove = () => liftsMove() && !reducedMotion();
        this.darkSky = options.darkSky ?? ((): boolean => false);
        const render = (): void => this.render();
        this.stats = new RenderStats(options.statsContainer, options.showStats ?? ((): boolean => false));
        // the stencil buffer keeps overlapping piste triangles from darkening each other; transparent, so the sky
        // gradient of the page shows behind the terrain
        this.renderer = new WebGLRenderer({ antialias: true, stencil: true, alpha: true });
        this.renderer.setPixelRatio(this.restingPixelRatio());
        container.appendChild(this.renderer.domElement);
        this.labelView = new HtmlLabelView(container, options.labels ?? DEFAULT_RENDERING_STYLE.labels);

        // baked cast shadows and sky occlusion, shared by the terrain and everything on it (ADR-0040)
        const light = new TerrainLightUniforms(
            options.lightStrength ?? {
                shadow: DEFAULT_RENDERING_STYLE.terrain.shadowStrength,
                occlusion: DEFAULT_RENDERING_STYLE.terrain.occlusionStrength,
            }
        );
        this.terrain = new TerrainSurface(
            this.scene,
            light,
            this.temperature,
            {
                creaseAngleDegrees: options.creaseAngleDegrees ?? DEFAULT_RENDERING_STYLE.terrain.creaseAngleDegrees,
                calmShare: options.calmShare ?? DEFAULT_RENDERING_STYLE.terrain.calmShare,
            },
            () => this.renderer.capabilities.getMaxAnisotropy(),
            render
        );
        this.layers = new LayerObjects(this.scene, light, this.temperature, container);
        this.traffic = new LiftTraffic(this.scene, light);

        this.haze = createHaze(this.hazeColor(), hazeFor(0));
        this.scene.fog = this.haze;
        this.scene.add(new HemisphereLight(SKY_LIGHT, GROUND_LIGHT, HEMISPHERE_INTENSITY));
        // the baked shadows are cast in the same direction
        const sun = new DirectionalLight(SUN_COLOR, SUN_INTENSITY);
        sun.position.set(...sunDirection(options.sunAzimuthDegrees ?? DEFAULT_RENDERING_STYLE.terrain.sunAzimuthDegrees));
        this.scene.add(sun);

        const canvas = this.renderer.domElement;
        this.rig = new CameraRig(canvas, {
            reducedMotion,
            centreIn: options.centreIn ?? ((): undefined => undefined),
            onChange: render,
            onClick: (x, y, touch) => this.selection.select(x, y, touch),
        });
        this.selection = new FeatureSelection({
            canvas,
            scene: this.scene,
            container,
            rig: this.rig,
            labels: this.labelView,
            terrain: () => this.terrain.model,
            reducedMotion,
            render,
        });

        new ResizeObserver(() => this.resize()).observe(container);
        this.resize();
        this.renderer.setAnimationLoop((time) => this.frame(time));
    }

    showTerrain(model: TerrainModel, view: ViewState): void {
        this.disposeTerrain();
        this.terrain.show(model);
        this.rig.setTerrain(model);
        this.setView(view);
    }

    setSurface(appearance: SurfaceAppearance): Promise<void> {
        return this.terrain.setAppearance(appearance);
    }

    setTerrainLight(light: TerrainLight): void {
        this.terrain.setLight(light);
    }

    setTemperatures(temperatures: readonly AirTemperature[] | undefined): void {
        this.temperature.set(temperatures, this.terrain.model?.verticalExaggeration ?? 1);
        this.render();
    }

    showLayer(id: string, geometry: LayerGeometry, drawOrder: number): void {
        this.disposeLayer(id);
        this.layers.show(id, geometry, drawOrder);
        if (geometry.ground.length > 0) this.terrain.addGround(id, geometry.ground);
        this.traffic.show(id, geometry.vehicles);
        this.selection.setLayer(id, geometry);
        this.labelView.show(id, geometry.labels);
        this.render();
    }

    removeLayer(id: string): void {
        this.disposeLayer(id);
        this.render();
    }

    clear(): void {
        this.disposeTerrain();
        this.render();
    }

    setView(view: ViewState): void {
        this.rig.setView(view);
        this.render();
        this.viewMoved = true;
    }

    onViewChange(listener: (view: ViewState) => void): void {
        this.viewListeners.push(listener);
    }

    onViewRender(listener: (view: ViewState | undefined) => void): void {
        this.renderListeners.push(listener);
    }

    onFeatureSelect(listener: FeatureSelectListener): void {
        this.selection.onSelect(listener);
    }

    moveSelectionFlag(distanceM: number): void {
        this.selection.moveFlag(distanceM);
    }

    highlightBusLine(id: string | undefined): void {
        this.selection.highlightBusLine(id);
    }

    previewBusStop(targetId: string | undefined): void {
        this.selection.previewBusStop(targetId);
    }

    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined {
        return this.selection.selectBusStop(targetId, lineId);
    }

    showFoundPlace(found: FoundPlace, others: readonly FeatureTarget[]): void {
        this.selection.selectFound(found, others);
    }

    clearFeatureSelection(): void {
        this.selection.clear();
    }

    setMaxPixelRatio(ratio: number): void {
        this.maxPixelRatio = ratio;
        this.setPixelRatio(this.restingPixelRatio());
    }

    /** One step of the animation loop; the scene is rendered only when something has changed or lift vehicles in view move. */
    private frame(time: number): void {
        this.stats.update(time, this.renderer, this.rig.camera);
        const seconds = this.lastFrameTime === undefined ? 0 : Math.min((time - this.lastFrameTime) / 1000, MAX_FRAME_SECONDS);
        this.lastFrameTime = time;
        this.updateHazeColor();
        const liftsMove = this.liftsMove();
        if (liftsMove) this.traffic.advance(seconds);
        this.selection.update(time);
        if (this.rig.advance(seconds, this.selection.flag)) {
            // the first frame of a movement is still sharp; the following ones have fewer pixels
            this.setPixelRatio(MOVING_PIXEL_RATIO);
            this.render();
            this.viewMoved = true;
        } else if (this.viewMoved) {
            this.viewMoved = false;
            this.setPixelRatio(this.restingPixelRatio());
            const { view } = this.rig;
            this.viewListeners.forEach((listener) => listener(view));
        } else if (liftsMove && this.traffic.inView && time - this.lastRenderTime >= TRAFFIC_FRAME_MS) {
            this.renderScene();
        }
    }

    private hazeColor(): number {
        return this.darkSky() ? DARK_HAZE_COLOR : HAZE_COLOR;
    }

    /** Follows the sky of the page, which changes with the appearance while the camera rests. */
    private updateHazeColor(): void {
        const color = this.hazeColor();
        if (this.haze.color.getHex() === color) return;
        this.haze.color.setHex(color);
        this.renderScene();
    }

    private disposeLayer(id: string): void {
        this.selection.removeLayer(id);
        this.layers.remove(id);
        this.terrain.removeGround(id);
        this.traffic.remove(id);
        this.labelView.show(id, []);
    }

    private disposeTerrain(): void {
        for (const id of this.layers.ids) this.disposeLayer(id);
        this.selection.reset();
        this.layers.resetStencil();
        this.terrain.dispose();
        this.temperature.set(undefined, 1);
        this.rig.setTerrain(undefined);
    }

    private resize(): void {
        const { clientWidth, clientHeight } = this.container;
        this.renderer.setSize(clientWidth, clientHeight);
        this.rig.resize(clientWidth, clientHeight);
        this.layers.resize();
        this.selection.resize();
        this.render();
    }

    private render(): void {
        this.rig.constrain();
        const { x, y, z } = this.rig.camera.position;
        updateHaze(this.haze, hazeFor(this.rig.distanceToTarget));
        this.layers.updateVisibility({ x, y, z }, this.rig.distanceToTarget);
        const { clientWidth, clientHeight } = this.container;
        const start = performance.now();
        this.labelView.update(this.rig.camera, clientWidth, clientHeight);
        this.renderScene(start);
        const view = this.terrain.model && this.rig.view;
        this.renderListeners.forEach((listener) => listener(view));
    }

    /** Draws the scene as the camera sees it; enough on its own while only lift vehicles move. */
    private renderScene(start = performance.now()): void {
        this.lastRenderTime = this.lastFrameTime ?? 0;
        this.traffic.update(this.rig.camera);
        this.renderer.render(this.scene, this.rig.camera);
        this.stats.count(performance.now() - start);
    }

    private restingPixelRatio(): number {
        return Math.min(window.devicePixelRatio, this.maxPixelRatio);
    }

    /**
     * Renders fewer pixels while the camera moves (NFR-PERF-006). Resizing the canvas clears it, so the frame is
     * rendered again right away.
     */
    private setPixelRatio(ratio: number): void {
        const next = Math.min(ratio, this.restingPixelRatio());
        if (next === this.renderer.getPixelRatio()) return;
        this.renderer.setPixelRatio(next);
        this.render();
    }
}
