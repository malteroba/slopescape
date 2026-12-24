import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DirectionalLight,
    DoubleSide,
    Fog,
    HemisphereLight,
    MOUSE,
    Mesh,
    MeshLambertMaterial,
    NotEqualStencilFunc,
    type Object3D,
    PerspectiveCamera,
    ReplaceStencilOp,
    SRGBColorSpace,
    Scene,
    TOUCH,
    Texture,
    Vector3,
    WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { FeatureSelectListener, SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import { distanceOnTrack, positionOnTrack } from '@/domain/feature-info/descent-track';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import { type Pick, type ScreenPoint, pickTarget } from '@/domain/feature-info/feature-picking';
import type { Label } from '@/domain/feature-info/labels';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import { isTileInRange } from '@/domain/geometry/small-objects';
import type { SolidMesh, SolidTile } from '@/domain/geometry/solid-mesh';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LiftStationOutline } from '@/domain/map-features/building-blocks';
import { hexToRgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import { stationEdgesOf } from '@/domain/ski/ski-targets';
import { DEFAULT_RENDERING_STYLE, type LabelStyle } from '@/domain/style/rendering-style';
import type { DrapedSurface } from '@/domain/terrain/draped-surface';
import { SUN_DIRECTION, type TerrainLight, facetLight, vertexLight } from '@/domain/terrain/terrain-light';
import { type TerrainModel, terrainElementAt, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { intersectTerrain } from '@/domain/terrain/terrain-raycast';
import { flyView, isFlyInputIdle } from '@/domain/view/camera-fly';
import { type VisibleArea, approach, centreShift } from '@/domain/view/centre-view';
import { depthRange } from '@/domain/view/depth-range';
import { type GroundShift, type PanSample, glide, grabPanShift, isGlideOver, releaseVelocity } from '@/domain/view/grab-pan';
import { type ViewState, constrainView, terrainDiagonal } from '@/domain/view/view-state';
import { applyCreaseShading } from './crease-shading';
import { GrabPanInput } from './grab-pan-input';
import { withGroundUnderMap } from './ground-under-map';
import { HOVER_LAYER, HtmlLabelView } from './html-label-view';
import { KeyboardFlyInput } from './keyboard-fly-input';
import { RenderStatsOverlay } from './render-stats-overlay';
import { applySnowShading } from './snow-shading';
import { type TerrainLightStrength, TerrainLightUniforms } from './terrain-light-shading';

/** Haze at the horizon: the fog colour and the lower end of the sky gradient behind the canvas (`#viewport` in CSS). */
const HORIZON_COLOR = 0xe6eef4;
/** Light grey with a slight blue tint, to go with the snow. */
const BASE_COLOR = 0xaab6c4;
/** Cool light from the sky, warm light bounced from the ground. */
const SKY_LIGHT = 0xd6e4ff;
const GROUND_LIGHT = 0x7a6b58;
const HEMISPHERE_INTENSITY = 1;
/** Warm sunlight; strong enough that level ground does not look grey under the low sun. */
const SUN_COLOR = 0xfff0dc;
const SUN_INTENSITY = 3.8;
const MIN_CLEARANCE_M = 30;
const DEFAULT_MAX_PIXEL_RATIO = 2;
/** Pixel ratio while the camera moves; the full one returns when it comes to rest. */
const MOVING_PIXEL_RATIO = 1;
/** Keyboard fly speed in metres per second per metre of camera-target distance (moves faster when zoomed out). */
const FLY_SPEED_PER_DISTANCE = 0.6;
const FLY_FAST_FACTOR = 3;
/** Grab panning follows the pointer up to this many times the distance of the grabbed point (not to the horizon). */
const GRAB_REACH_FACTOR = 4;
/** Caps the glide after a release, in metres per second per metre of camera-target distance. */
const MAX_GLIDE_SPEED_PER_DISTANCE = 4;
/** Caps a frame's time step so a stalled tab does not jump the camera. */
const MAX_FRAME_SECONDS = 0.1;
/** How often the stats panel is refreshed. */
const STATS_INTERVAL_MS = 500;
/** Render orders reserved for each layer, more than one has surfaces and lines. */
const RENDER_ORDERS_PER_LAYER = 100;
/** Stencil values are 8 bit; 0 is the cleared buffer. */
const MAX_STENCIL_REF = 255;

/** How close the pointer must come to a lift, run or restaurant, in CSS pixels; fingers are less precise. */
const PICK_TOLERANCE_MOUSE_PX = 8;
const PICK_TOLERANCE_TOUCH_PX = 20;
/** Highlight of the hovered or selected lift, run or restaurant: a white halo with the feature's colour on top. */
const HIGHLIGHT_HALO_PX = 9;
const HIGHLIGHT_CORE_PX = 4;
/** Drawn after all layers. */
const HIGHLIGHT_RENDER_ORDER = 10_000;
/** Label layer of the stop pins of the shown bus line (FR-FEAT-020). */
const BUS_LINE_PINS = 'bus-line';
/** Label layer of the flag of the selected feature. */
const SELECTION_LAYER = 'feature-selection';
/** The foot of a flag stands this far below the centre of the visible area, so that the flag itself is in the centre. */
const FLAG_BELOW_CENTRE_PX = 50;
/** Centring a flag takes it at most this many camera-target distances away: in a flat view it stays lower instead. */
const CENTRE_REACH_FACTOR = 2;
/** The flag is centred when less than this is left, per metre of camera distance (about half a pixel). */
const CENTRED_PER_DISTANCE = 0.0005;

/** The pin of a stop of the shown bus line, in the colour of the selected stop; it belongs to the stop's target. */
function busStopPin(stop: { targetId: string; position: Vec3 }, selected: FeatureTarget): Label {
    return {
        id: `${BUS_LINE_PINS}:${stop.targetId}`,
        targetId: stop.targetId,
        kind: 'pin',
        icon: selected.info.icon,
        ...(selected.info.colors[0] !== undefined && { color: selected.info.colors[0] }),
        position: stop.position,
        title: '',
        priority: 0,
    };
}

/** A highlight with a `growFrom` point grows from it to its full size in this time (as fast as a flag is hoisted). */
const HIGHLIGHT_GROW_MS = 250;
/** Depth bias of the highlight towards the camera (stronger than the run surfaces' -1). */
const HIGHLIGHT_POLYGON_OFFSET = -4;

type LayerObject = Mesh<BufferGeometry, MeshLambertMaterial> | LineSegments2;

export class ThreeSceneRenderer implements SceneRenderer {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(45, 1, 1, 100_000);
    private readonly controls: OrbitControls;
    private readonly sun = new DirectionalLight(SUN_COLOR, SUN_INTENSITY);
    private terrainMeshes: Mesh<BufferGeometry, MeshLambertMaterial>[] = [];
    /** Terrain edges whose faces meet at this angle or more are shaded sharp (ridges). */
    private readonly creaseAngleDegrees: number;
    private terrainModel: TerrainModel | undefined;
    /** Triangle corners of the terrain surface when its vertices are not shared (low-poly: colours per facet). */
    private terrainCorners: Uint32Array | undefined;
    private readonly layers = new Map<string, LayerObject[]>();
    /** Ground added by the layers (`LayerGeometry.ground`), drawn with the material of the terrain. */
    private readonly addedGround = new Map<string, Mesh<BufferGeometry, MeshLambertMaterial>>();
    private readonly labelView: HtmlLabelView;
    /** Last stencil value handed out; every transparent surface and line gets its own (see `nextStencilRef`). */
    private stencilRef = 0;
    /** Render order handed out last to a surface or line; starts at the layer's own range (`showLayer`). */
    private renderOrder = 0;
    private surfaceTexture: Texture<ImageBitmap> | undefined;
    private readonly flyInput = new KeyboardFlyInput(window);
    private lastFrameTime: number | undefined;
    private readonly viewListeners: ((view: ViewState) => void)[] = [];
    /** Meshes of small-object tiles, shown only near the camera (NFR-PERF-005). */
    private readonly smallObjectTiles = new WeakMap<Object3D, SolidTile>();
    /** Lines hidden while the camera is farther than this from its target (`FeatureLayer.maxViewDistance`). */
    private readonly maxViewDistances = new WeakMap<Object3D, number>();
    /** The terrain point held under the pointer while panning, with the reach and the shifts so far. */
    private grab: { point: Vec3; reachM: number; samples: PanSample[] } | undefined;
    /** Velocity of the glide after a pan, until it has slowed down. */
    private glideVelocity: GroundShift | undefined;
    /** The view is moving the flag of the selection to the centre of the visible area (FR-CAM-009). */
    private centring = false;
    /** The view was panned since the last frame. */
    private panned = false;
    /** The camera moved since the last view change was reported. */
    private viewMoved = false;
    /** Lifts and runs the pointer can hover and select, by layer (FR-FEAT-008). */
    private readonly targets = new Map<string, FeatureTarget[]>();
    /** Lift station outlines by layer, highlighted with their lift. */
    private readonly liftStations = new Map<string, LiftStationOutline[]>();
    private hover: { pick: Pick; highlight: LineSegments2[] } | undefined;
    private selection: { pick: Pick; highlight: LineSegments2[] } | undefined;
    /** The bus line of the selected stop chosen in its details panel (FR-FEAT-020). */
    private busLine: LineSegments2[] | undefined;
    /** Highlights growing from a point (`FeatureTarget.growFrom`), with the time they started. */
    private growing: { lines: LineSegments2[]; from: Vec3; start: number }[] = [];
    private readonly reducedMotion: () => boolean;
    private readonly centreIn: () => VisibleArea | undefined;
    private maxPixelRatio: number;
    /** Last pointer position over the canvas while no button is pressed; picked once per frame. */
    private hoverPointer: { x: number; y: number } | undefined;
    private hoverDirty = false;
    private readonly selectListeners: FeatureSelectListener[] = [];
    private readonly statsContainer: HTMLElement | undefined;
    private readonly statsVisible: () => boolean;
    private stats: { overlay: RenderStatsOverlay; since: number; frames: number; renderMs: number } | undefined;
    /** Baked cast shadows and sky occlusion, shared by the terrain and everything on it (ADR-0040). */
    private readonly terrainLight: TerrainLightUniforms;

    /** Longest texture side the GPU accepts (WebGL2 guarantees 4096). */
    get maxTextureSize(): number {
        return this.renderer.capabilities.maxTextureSize;
    }

    /**
     * `statsContainer`: shows frame rate, draw calls, triangles and memory there while `showStats` says so (FR-SET-007).
     * `reducedMotion`: asked before every animation (FR-SET-003).
     * `centreIn`: the part of the canvas to centre the selected flag in (FR-CAM-009); undefined: the view stays.
     */
    constructor(
        private readonly container: HTMLElement,
        options: {
            statsContainer?: HTMLElement;
            showStats?: () => boolean;
            creaseAngleDegrees?: number;
            /** Strength of the baked cast shadows and sky occlusion (ADR-0040). */
            lightStrength?: TerrainLightStrength;
            labels?: LabelStyle;
            maxPixelRatio?: number;
            reducedMotion?: () => boolean;
            centreIn?: () => VisibleArea | undefined;
        } = {}
    ) {
        this.maxPixelRatio = options.maxPixelRatio ?? DEFAULT_MAX_PIXEL_RATIO;
        this.reducedMotion = options.reducedMotion ?? ((): boolean => false);
        this.centreIn = options.centreIn ?? ((): undefined => undefined);
        this.creaseAngleDegrees = options.creaseAngleDegrees ?? DEFAULT_RENDERING_STYLE.terrain.creaseAngleDegrees;
        this.statsContainer = options.statsContainer;
        this.statsVisible = options.showStats ?? ((): boolean => false);
        this.terrainLight = new TerrainLightUniforms(
            options.lightStrength ?? {
                shadow: DEFAULT_RENDERING_STYLE.terrain.shadowStrength,
                occlusion: DEFAULT_RENDERING_STYLE.terrain.occlusionStrength,
            }
        );
        // the stencil buffer keeps overlapping piste triangles from darkening each other; transparent, so the sky
        // gradient of the page shows behind the terrain
        this.renderer = new WebGLRenderer({ antialias: true, stencil: true, alpha: true });
        this.renderer.setPixelRatio(this.restingPixelRatio());
        container.appendChild(this.renderer.domElement);
        this.labelView = new HtmlLabelView(container, options.labels ?? DEFAULT_RENDERING_STYLE.labels);

        this.scene.add(new HemisphereLight(SKY_LIGHT, GROUND_LIGHT, HEMISPHERE_INTENSITY));
        // from the north-west (-x, -z) at 30° elevation; the baked shadows are cast in the same direction
        this.sun.position.set(...SUN_DIRECTION);
        this.scene.add(this.sun);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
        this.controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
        // panning is grab panning (`GrabPanInput`); the controls rotate and zoom, damped
        this.controls.enablePan = false;
        this.controls.enableDamping = true;
        this.controls.zoomToCursor = true;
        this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
        this.controls.minDistance = 100;
        this.controls.addEventListener('change', () => this.render());
        this.controls.addEventListener('start', () => {
            this.stopMoving();
            this.pivotOnTerrain();
        });
        this.showPanCursor(this.renderer.domElement);
        new GrabPanInput(
            this.renderer.domElement,
            {
                start: (x, y, time) => this.startGrab(x, y, time),
                move: (x, y, time) => this.moveGrab(x, y, time),
                end: (time, released) => this.endGrab(time, released),
            },
            {
                start: () => this.startTapRotate(),
                move: (deltaX, deltaY) => this.tapRotate(deltaX, deltaY),
                end: () => undefined,
            },
            (x, y, touch) => this.select(x, y, touch)
        );
        this.trackHover(this.renderer.domElement);

        new ResizeObserver(() => this.resize()).observe(container);
        this.resize();
        this.renderer.setAnimationLoop((time) => {
            this.toggleStats();
            this.showStats(time);
            const seconds = this.lastFrameTime === undefined ? 0 : Math.min((time - this.lastFrameTime) / 1000, MAX_FRAME_SECONDS);
            this.lastFrameTime = time;
            if (this.hoverDirty) {
                this.hoverDirty = false;
                this.updateHover();
            }
            this.grow(time);
            const flew = this.fly(seconds);
            if (flew) this.centring = false;
            this.centreOn(seconds);
            const panned = this.glideOn(seconds) || this.panned;
            this.panned = false;
            if (this.controls.update() || flew || panned) {
                // the first frame of a movement is still sharp; the following ones have fewer pixels
                this.setPixelRatio(MOVING_PIXEL_RATIO);
                this.render();
                this.viewMoved = true;
            } else if (this.viewMoved) {
                this.viewMoved = false;
                this.setPixelRatio(this.restingPixelRatio());
                this.reportView();
            }
        });
    }

    showTerrain(model: TerrainModel, view: ViewState): void {
        this.disposeTerrain();
        // the low-poly surface gets three vertices of its own per triangle, so it can be coloured facet by facet
        this.terrainCorners = model.surface === 'simplified' ? model.indices : undefined;
        const surface = new BufferGeometry();
        surface.setAttribute('position', new BufferAttribute(this.byCorner(model.positions, 3), 3));
        surface.setAttribute('color', new BufferAttribute(this.byCorner(model.colors, 3), 3));
        surface.setAttribute('uv', new BufferAttribute(this.byCorner(model.uvs, 2), 2));
        if (!this.terrainCorners) surface.setIndex(new BufferAttribute(model.indices, 1));
        surface.computeVertexNormals();
        // lit evenly until the baked light arrives (`setTerrainLight`); one byte per channel
        const corners = surface.getAttribute('position').count;
        surface.setAttribute('terrainLight', new BufferAttribute(new Uint8Array(corners * 2).fill(255), 2, true));

        const base = new BufferGeometry();
        base.setAttribute('position', new BufferAttribute(model.base.positions, 3));
        base.setIndex(new BufferAttribute(model.base.indices, 1));

        // pushed back in the depth buffer so that the pistes and lifts on the surface stay visible
        const material = new MeshLambertMaterial({
            vertexColors: true,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
        });
        // the low-poly mesh shows its facets (ADR-0023); the full grid keeps smooth slopes with sharp crests
        applyCreaseShading(material, model.surface === 'simplified' ? 0 : this.creaseAngleDegrees);
        const crease = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer): void => {
            crease(shader, renderer);
            shader.fragmentShader = withGroundUnderMap(shader.fragmentShader);
            this.terrainLight.apply(shader, 'attribute');
        };
        this.terrainMeshes = [
            new Mesh(surface, material),
            new Mesh(base, new MeshLambertMaterial({ color: BASE_COLOR, flatShading: true })),
        ];
        this.scene.add(...this.terrainMeshes);
        this.terrainModel = model;

        const diagonal = terrainDiagonal(model);
        this.controls.maxDistance = diagonal * 2;
        this.scene.fog = new Fog(HORIZON_COLOR, diagonal * 0.9, diagonal * 3);
        this.setView(view);
    }

    async setSurface(appearance: SurfaceAppearance): Promise<void> {
        const mesh = this.terrainMeshes[0];
        if (!mesh) return;
        if (appearance.kind === 'vertex-colors') {
            mesh.geometry.setAttribute('color', new BufferAttribute(this.byCorner(appearance.colors, 3), 3));
            this.applySurfaceMaterial(mesh, undefined);
            return;
        }
        if (appearance.kind === 'facet-colors') {
            if (!this.setFacetColors(mesh, appearance.colors)) return;
            this.applySurfaceMaterial(mesh, undefined);
            return;
        }
        const ground = appearance.facetColors !== undefined && this.setFacetColors(mesh, appearance.facetColors);
        // ImageBitmaps ignore WebGL's UNPACK_FLIP_Y, so flip while decoding (v = 1 is the northern edge); a land cover
        // over the ground is premultiplied, so filtering does not darken the edges of its shapes
        const bitmap = await createImageBitmap(appearance.image, {
            imageOrientation: 'flipY',
            premultiplyAlpha: ground ? 'premultiply' : 'default',
        });
        if (!(appearance.image instanceof Blob)) appearance.image.close();
        if (this.terrainMeshes[0] !== mesh) {
            bitmap.close();
            return;
        }
        const texture = new Texture(bitmap);
        texture.flipY = false;
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        texture.needsUpdate = true;
        this.applySurfaceMaterial(mesh, texture, ground);
    }

    /** `values` (`size` per vertex) per triangle corner when the surface does not share vertices, else unchanged. */
    private byCorner(values: Float32Array, size: number): Float32Array {
        const corners = this.terrainCorners;
        if (!corners) return values;
        const out = new Float32Array(corners.length * size);
        for (let i = 0; i < corners.length; i++) out.set(values.subarray(corners[i]! * size, corners[i]! * size + size), i * size);
        return out;
    }

    /** Colours each facet (sRGB, three per triangle); false if the surface shares its vertices. */
    private setFacetColors(mesh: Mesh<BufferGeometry, MeshLambertMaterial>, srgb: Float32Array): boolean {
        if (!this.terrainCorners) return false;
        const linear = toLinear(srgb, new Color());
        const colors = new Float32Array(linear.length * 3);
        for (let t = 0; t < linear.length / 3; t++) {
            const rgb = linear.subarray(3 * t, 3 * t + 3);
            colors.set(rgb, 9 * t);
            colors.set(rgb, 9 * t + 3);
            colors.set(rgb, 9 * t + 6);
        }
        mesh.geometry.setAttribute('color', new BufferAttribute(colors, 3));
        return true;
    }

    showLayer(id: string, geometry: LayerGeometry, drawOrder: number): void {
        const { lines, surfaces, solids, smallObjects, labels } = geometry;
        this.disposeLayer(id);
        const tiles = smallObjects
            .filter((tile) => tile.mesh.positions.length > 0)
            .map((tile) => {
                const mesh = this.solidMesh(tile.mesh);
                this.smallObjectTiles.set(mesh, tile);
                return mesh;
            });
        // opaque solids are sorted by depth; surfaces and lines lie at the same height and follow the order of the layers
        this.renderOrder = drawOrder * RENDER_ORDERS_PER_LAYER;
        // surfaces before lines, so that lines stay visible on top of the fills
        const objects: LayerObject[] = [
            ...solids.filter((solid) => solid.positions.length > 0).map((solid) => this.solidMesh(solid)),
            ...tiles,
            // each surface with its outline right after it, so the next surface covers both
            ...surfaces.flatMap((surface) => [
                ...(surface.positions.length > 0 ? [this.surfaceMesh(surface)] : []),
                ...(surface.outline && surface.outline.positions.length > 0 ? [this.lineSegments(surface.outline)] : []),
            ]),
            ...lines.filter((line) => line.positions.length > 0).map((line) => this.lineSegments(line)),
        ];
        this.layers.set(id, objects);
        if (objects.length > 0) this.scene.add(...objects);
        if (geometry.ground.length > 0) this.addGround(id, geometry.ground);
        this.targets.set(id, geometry.targets);
        this.liftStations.set(id, geometry.liftStations);
        this.labelView.show(id, labels);
        this.render();
    }

    removeLayer(id: string): void {
        this.disposeLayer(id);
        this.render();
    }

    private addGround(id: string, positions: Float32Array): void {
        const [model, terrain] = [this.terrainModel, this.terrainMeshes[0]];
        if (!model || !terrain) return;
        const { min, max } = model.bounds;
        const corners = positions.length / 3;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        // the outermost samples lie half a cell inside the texture, so the coordinates run between theirs
        const [u0, v0] = [model.uvs[0]!, model.uvs[1]!];
        const [u1, v1] = [model.uvs.at(-2)!, model.uvs.at(-1)!];
        const uvs = new Float32Array(corners * 2);
        for (let i = 0; i < corners; i++) {
            uvs[2 * i] = u0 + ((positions[3 * i]! - min.x) / (max.x - min.x)) * (u1 - u0);
            uvs[2 * i + 1] = v0 + ((positions[3 * i + 2]! - min.z) / (max.z - min.z)) * (v1 - v0);
        }
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, terrain.material);
        this.addedGround.set(id, mesh);
        this.colorAddedGround(mesh);
        this.scene.add(mesh);
    }

    /** Takes colour and light of every flat face (one triangle, or two in a row) from the terrain below its first triangle. */
    private colorAddedGround(mesh: Mesh<BufferGeometry, MeshLambertMaterial>): void {
        const [model, terrain] = [this.terrainModel, this.terrainMeshes[0]?.geometry];
        if (!model || !terrain) return;
        const { array: positions, count } = mesh.geometry.getAttribute('position');
        const colors = new Float32Array(count * 3);
        const light = new Uint8Array(count * 2);
        const from = { color: terrain.getAttribute('color').array, light: terrain.getAttribute('terrainLight').array };
        const { array: normals } = mesh.geometry.getAttribute('normal');
        let element = 0;
        for (let i = 0; i < count; i += 3) {
            const centre = (axis: number): number =>
                (positions[3 * i + axis]! + positions[3 * i + 3 + axis]! + positions[3 * i + 6 + axis]!) / 3;
            const goesOn = i > 0 && [0, 1, 2].every((axis) => Math.abs(normals[3 * i + axis]! - normals[3 * i - 3 + axis]!) < 0.02);
            if (!goesOn) element = terrainElementAt(model, centre(0), centre(2)) * (this.terrainCorners ? 3 : 1);
            for (let k = i; k < i + 3; k++) {
                for (let c = 0; c < 3; c++) colors[3 * k + c] = from.color[3 * element + c]!;
                for (let c = 0; c < 2; c++) light[2 * k + c] = from.light[2 * element + c]!;
            }
        }
        mesh.geometry.setAttribute('color', new BufferAttribute(colors, 3));
        mesh.geometry.setAttribute('terrainLight', new BufferAttribute(light, 2, true));
    }

    /** Opaque, flat-shaded blocks standing on the terrain. */
    private solidMesh(solid: SolidMesh): Mesh<BufferGeometry, MeshLambertMaterial> {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(solid.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(solid.colors, new Color()), 3));
        if (solid.indices) geometry.setIndex(new BufferAttribute(solid.indices, 1));
        // flat shading takes the normal of each triangle in the shader; vertex normals would only cost memory
        const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
        if (solid.snow) applySnowShading(material, solid.snow);
        return new Mesh(geometry, this.withTerrainLight(material));
    }

    /** Lights a material on the terrain with the baked light of the ground below it (ADR-0040), on top of its own shading. */
    private withTerrainLight(material: MeshLambertMaterial): MeshLambertMaterial {
        const ownShading = material.onBeforeCompile.bind(material);
        const ownKey = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer): void => {
            ownShading(shader, renderer);
            this.terrainLight.apply(shader, 'map');
        };
        material.customProgramCacheKey = (): string => `terrain-light-map ${ownKey}`;
        return material;
    }

    setTerrainLight(light: TerrainLight): void {
        const model = this.terrainModel;
        const surface = this.terrainMeshes[0]?.geometry;
        if (!model || !surface) return;
        this.terrainLight.set(light, model);
        // one light per facet on the low-poly surface (ADR-0024), per vertex on the full grid
        const values = this.terrainCorners ? facetLight(light, model) : vertexLight(light, model);
        const perVertex = this.terrainCorners ? 3 : 1;
        const bytes = new Uint8Array(values.length * perVertex);
        for (let i = 0; i < values.length / 2; i++) {
            for (let k = 0; k < perVertex; k++) {
                bytes[2 * (i * perVertex + k)] = Math.round(values[2 * i]! * 255);
                bytes[2 * (i * perVertex + k) + 1] = Math.round(values[2 * i + 1]! * 255);
            }
        }
        surface.setAttribute('terrainLight', new BufferAttribute(bytes, 2, true));
        for (const added of this.addedGround.values()) this.colorAddedGround(added);
        this.render();
    }

    /**
     * Transparent triangles on the terrain. Every pixel is blended at most once per surface (own stencil value),
     * so overlapping runs keep their opacity.
     */
    private surfaceMesh(surface: DrapedSurface): Mesh<BufferGeometry, MeshLambertMaterial> {
        const ref = this.nextStencilRef();
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(surface.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(surface.colors, new Color()), 3));
        geometry.setIndex(new BufferAttribute(surface.indices, 1));
        geometry.computeVertexNormals();
        const material = new MeshLambertMaterial({
            vertexColors: true,
            transparent: true,
            opacity: surface.opacity,
            depthWrite: false,
            side: DoubleSide,
            // three draws transparent double-sided meshes twice (back, then front); the stencil hides the second pass anyway
            forceSinglePass: true,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            stencilWrite: true,
            stencilRef: ref,
            stencilFunc: NotEqualStencilFunc,
            stencilZPass: ReplaceStencilOp,
        });
        const mesh = new Mesh(geometry, this.withTerrainLight(material));
        mesh.renderOrder = ++this.renderOrder;
        return mesh;
    }

    /**
     * Lines of constant screen width; transparent ones blend the joints of overlapping segments only once. All lines
     * are drawn in the transparent pass, ordered with the piste surfaces (render order), which lie at the same height
     * and would otherwise cover opaque lines.
     */
    private lineSegments(layer: FeatureLayer): LineSegments2 {
        const ref = this.nextStencilRef();
        const geometry = new LineSegmentsGeometry();
        geometry.setPositions(layer.positions);
        geometry.setColors(toLinear(layer.colors, new Color()));
        const material = new LineMaterial({ linewidth: layer.width, vertexColors: true, transparent: true });
        if (layer.opacity < 1) {
            Object.assign(material, {
                opacity: layer.opacity,
                depthWrite: false,
                stencilWrite: true,
                stencilRef: ref,
                stencilFunc: NotEqualStencilFunc,
                stencilZPass: ReplaceStencilOp,
            });
        }
        material.resolution.set(this.container.clientWidth, this.container.clientHeight);
        const line = new LineSegments2(geometry, material);
        line.renderOrder = ++this.renderOrder;
        if (layer.maxViewDistance !== undefined) this.maxViewDistances.set(line, layer.maxViewDistance);
        return line;
    }

    /** Wraps after 255 objects. */
    private nextStencilRef(): number {
        this.stencilRef = (this.stencilRef % MAX_STENCIL_REF) + 1;
        return this.stencilRef;
    }

    setView(view: ViewState): void {
        this.centring = false;
        this.camera.position.set(view.cameraPosition.x, view.cameraPosition.y, view.cameraPosition.z);
        this.controls.target.set(view.target.x, view.target.y, view.target.z);
        this.controls.update();
        this.render();
        this.viewMoved = true;
    }

    onViewChange(listener: (view: ViewState) => void): void {
        this.viewListeners.push(listener);
    }

    onFeatureSelect(listener: FeatureSelectListener): void {
        this.selectListeners.push(listener);
    }

    moveSelectionFlag(distanceM: number): void {
        const pick = this.selection?.pick;
        if (!this.selection || !pick?.target.track) return;
        const point = positionOnTrack(pick.target.track, distanceM);
        this.selection.pick = { ...pick, point };
        this.labelView.move(SELECTION_LAYER, pick.target.id, point);
        this.startCentring();
        // flags are HTML over the canvas: the scene itself need not be drawn again
        this.labelView.update(this.camera, this.container.clientWidth, this.container.clientHeight);
    }

    highlightBusLine(id: string | undefined): void {
        if (this.busLine) this.removeHighlight(this.busLine);
        const target = this.selection?.pick.target;
        const line = id !== undefined ? target?.busLines?.find((candidate) => candidate.id === id) : undefined;
        // drawn like a highlight, in the stop's colour; the stop's other lines stay hidden
        this.busLine =
            target && line
                ? this.addHighlight(
                      { ...target, lines: line.lines, lineColors: line.lines.map(() => target.lineColors[0]!), growFrom: undefined },
                      1,
                      false
                  )
                : undefined;
        // the pins of its stops, also where the transport pins are off; the other pins step back
        this.labelView.show(BUS_LINE_PINS, target && line ? line.stops.map((stop) => busStopPin(stop, target)) : [], { instant: true });
        this.labelView.focusPins(target && line ? BUS_LINE_PINS : undefined);
        this.render();
    }

    previewBusStop(targetId: string | undefined): void {
        const selected = this.selection?.pick.target;
        // the selected stop shows its flag already
        const target =
            targetId !== undefined && targetId !== selected?.id
                ? [...this.targets.values()].flat().find((candidate) => candidate.id === targetId)
                : undefined;
        const stop = selected?.busLines?.flatMap((line) => line.stops).find((candidate) => candidate.targetId === targetId);
        // on its roof, else on its line pin, which the flag then raises
        const point = target?.flagAnchor ?? stop?.position;
        this.setHover(target && point ? { target, point, onPin: true } : undefined);
    }

    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined {
        const target = [...this.targets.values()].flat().find((candidate) => candidate.id === targetId);
        const stop = this.selection?.pick.target.busLines
            ?.find((line) => line.id === lineId)
            ?.stops.find((candidate) => candidate.targetId === targetId);
        const point = target?.flagAnchor ?? stop?.position;
        if (!target || !point) return undefined;
        // the flag of the hovered stop (previewBusStop) becomes the selection flag in place
        const handOver = target === this.hover?.pick.target;
        this.setSelection({ target, point, onPin: true }, handOver);
        this.setHover(undefined, handOver);
        this.highlightBusLine(lineId);
        return target.info;
    }

    clearFeatureSelection(): void {
        this.setSelection(undefined);
    }

    /** Hover with the mouse (no button pressed): picked once per frame in the animation loop. */
    private trackHover(element: HTMLElement): void {
        element.addEventListener('pointermove', (event) => {
            if (event.pointerType !== 'mouse') return;
            this.hoverPointer = event.buttons === 0 ? { x: event.clientX, y: event.clientY } : undefined;
            this.hoverDirty = true;
        });
        element.addEventListener('pointerleave', () => {
            this.hoverPointer = undefined;
            this.hoverDirty = true;
        });
    }

    private updateHover(): void {
        const pick = this.hoverPointer && this.pick(this.hoverPointer.x, this.hoverPointer.y, PICK_TOLERANCE_MOUSE_PX);
        // the selected feature already shows its flag and highlight
        const shown = pick && pick.target !== this.selection?.pick.target ? pick : undefined;
        // onto or off a pin of the same target (unless the flag stands there anyway), the flag is shown anew: it raises
        // that pin or brings its own
        const previous = this.hover?.pick;
        const samePlace =
            previous !== undefined &&
            shown !== undefined &&
            (previous.onPin || shown.onPin ? samePoint(previous.point, shown.point) : true);
        if (shown && this.hover && previous?.target === shown.target && samePlace) {
            // the flag follows the pointer along the line
            this.hover.pick = shown;
            this.labelView.move(HOVER_LAYER, shown.target.id, shown.point);
            this.render();
        } else {
            this.setHover(shown);
        }
        if (this.renderer.domElement.style.cursor !== 'grabbing') this.renderer.domElement.style.cursor = pick ? 'pointer' : '';
    }

    /** A click or tap: selects the lift, run or restaurant under it, or clears the selection (FR-FEAT-008). */
    private select(clientX: number, clientY: number, touch: boolean): void {
        const pick = this.pick(clientX, clientY, touch ? PICK_TOLERANCE_TOUCH_PX : PICK_TOLERANCE_MOUSE_PX);
        if (!pick && !this.selection) return;
        // the hovered flag becomes the selection flag in place, without being lowered and hoisted again
        const handOver = pick !== undefined && pick.target === this.hover?.pick.target;
        this.setSelection(pick, handOver);
        if (pick) this.setHover(undefined, handOver);
        const distanceM = pick?.target.track && distanceOnTrack(pick.target.track, pick.point);
        this.selectListeners.forEach((listener) => listener(pick?.target.info, distanceM));
    }

    private setHover(pick: Pick | undefined, instant = false): void {
        if (this.hover) this.removeHighlight(this.hover.highlight);
        this.hover = pick && { pick, highlight: this.addHighlight(pick.target, 0.75, !instant) };
        this.labelView.show(HOVER_LAYER, pick ? [this.featureLabel(pick)] : [], { instant });
        this.render();
    }

    private setSelection(pick: Pick | undefined, instant = false): void {
        if (this.selection) this.removeHighlight(this.selection.highlight);
        if (this.busLine) {
            this.removeHighlight(this.busLine);
            this.labelView.show(BUS_LINE_PINS, [], { instant: true });
            this.labelView.focusPins(undefined);
        }
        this.busLine = undefined;
        this.selection = pick && { pick, highlight: this.addHighlight(pick.target, 1, !instant) };
        this.centring = false;
        if (pick) this.startCentring();
        this.labelView.show(SELECTION_LAYER, pick ? [this.featureLabel(pick)] : [], { instant });
        this.render();
    }

    private featureLabel({ target, point, title }: Pick): Label {
        return {
            id: target.id,
            kind: 'feature',
            icon: target.info.icon,
            ...(target.info.colors[0] !== undefined && { color: target.info.colors[0] }),
            position: point,
            // a lift hovered on its station pin names the station
            title: title ?? target.info.title,
            // e.g. an unnamed restaurant: its category is the title
            ...(target.info.subtitle !== '' && { subtitle: target.info.subtitle }),
            priority: Infinity,
        };
    }

    private addHighlight(target: FeatureTarget, opacity: number, animate: boolean): LineSegments2[] {
        const positions: number[] = [];
        // the core shows every piece in its own colour (a run may change difficulty on its way)
        const colors: number[] = [];
        // a lift together with its station buildings
        const stations = stationEdgesOf(target, [...this.targets.values()].flat(), [...this.liftStations.values()].flat());
        const lines = [...target.lines, ...stations];
        const lineColors = [...target.lineColors, ...stations.map(() => target.lineColors[0]!)];
        lines.forEach((line, l) => {
            const rgb = hexToRgb(lineColors[l]!);
            for (let i = 1; i < line.length; i++) {
                const a = line[i - 1]!;
                const b = line[i]!;
                positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
                colors.push(...rgb, ...rgb);
            }
        });
        const coreColors = toLinear(Float32Array.from(colors), new Color());
        const highlight = [
            { width: HIGHLIGHT_HALO_PX, colors: undefined },
            { width: HIGHLIGHT_CORE_PX, colors: coreColors },
        ].map(({ width, colors: vertexColors }, i) => {
            const geometry = new LineSegmentsGeometry();
            geometry.setPositions(positions);
            if (vertexColors) geometry.setColors(vertexColors);
            const material = new LineMaterial({
                linewidth: width,
                color: 0xffffff,
                vertexColors: vertexColors !== undefined,
                transparent: true,
                opacity,
                depthWrite: false,
                // pulled towards the camera like the run surfaces, so the terrain does not cut holes into it from afar
                polygonOffset: true,
                polygonOffsetFactor: HIGHLIGHT_POLYGON_OFFSET,
                polygonOffsetUnits: HIGHLIGHT_POLYGON_OFFSET,
            });
            material.resolution.set(this.container.clientWidth, this.container.clientHeight);
            const line = new LineSegments2(geometry, material);
            line.renderOrder = HIGHLIGHT_RENDER_ORDER + i;
            return line;
        });
        this.scene.add(...highlight);
        if (target.growFrom && animate && !this.reducedMotion()) {
            this.growing.push({ lines: highlight, from: target.growFrom, start: performance.now() });
            scaleAbout(highlight, target.growFrom, 0);
        }
        return highlight;
    }

    private removeHighlight(lines: readonly LineSegments2[]): void {
        this.growing = this.growing.filter((growth) => growth.lines !== lines);
        for (const line of lines) disposeObject(this.scene, line);
    }

    /** Grows the highlights started by `addHighlight` (ease-out, like the flag's pole), one step per frame. */
    private grow(time: number): void {
        if (this.growing.length === 0) return;
        for (const growth of this.growing) {
            const t = Math.min(Math.max((time - growth.start) / HIGHLIGHT_GROW_MS, 0), 1);
            scaleAbout(growth.lines, growth.from, 1 - (1 - t) ** 3);
        }
        this.growing = this.growing.filter((growth) => time - growth.start < HIGHLIGHT_GROW_MS);
        this.render();
    }

    /** The lift, run or restaurant under a point of the canvas, if any. */
    private pick(clientX: number, clientY: number, tolerancePx: number): Pick | undefined {
        if (!this.terrainModel) return undefined;
        const targets = [...this.targets.values()].flat();
        if (targets.length === 0) return undefined;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ray = this.pointerRay(clientX, clientY);
        const ground = intersectTerrain(this.terrainModel, ray.origin, ray.direction);
        const camera = this.camera.position;
        const projected = new Vector3();
        // pixels per metre at distance 1 (perspective camera, vertical field of view)
        const pxPerMAtOne = rect.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
        const toScreen = (p: Vec3): ScreenPoint | undefined => {
            projected.set(p.x, p.y, p.z).project(this.camera);
            if (projected.z > 1 || projected.z < -1) return undefined;
            const depth = Math.hypot(p.x - camera.x, p.y - camera.y, p.z - camera.z);
            return {
                x: rect.left + ((projected.x + 1) / 2) * rect.width,
                y: rect.top + ((1 - projected.y) / 2) * rect.height,
                depth,
                pxPerM: pxPerMAtOne / Math.max(depth, 1),
            };
        };
        return pickTarget(
            targets,
            toScreen,
            {
                x: clientX,
                y: clientY,
                ...(ground && {
                    groundDepth: Math.hypot(ground.x - camera.x, ground.y - camera.y, ground.z - camera.z),
                }),
            },
            tolerancePx,
            (targetId, position) => this.labelView.pinShiftPx(targetId, position)
        );
    }

    private reportView(): void {
        const { position } = this.camera;
        const { target } = this.controls;
        const view: ViewState = {
            cameraPosition: { x: position.x, y: position.y, z: position.z },
            target: { x: target.x, y: target.y, z: target.z },
        };
        this.viewListeners.forEach((listener) => listener(view));
    }

    /** Applies the keyboard fly input for the time elapsed since the last frame; returns whether the camera moved. */
    private fly(seconds: number): boolean {
        const input = this.flyInput.input;
        if (!this.terrainModel || isFlyInputIdle(input) || seconds <= 0) return false;

        const { position } = this.camera;
        const { target } = this.controls;
        const speed = position.distanceTo(target) * FLY_SPEED_PER_DISTANCE * (this.flyInput.fast ? FLY_FAST_FACTOR : 1);
        const next = flyView(
            { cameraPosition: { x: position.x, y: position.y, z: position.z }, target: { x: target.x, y: target.y, z: target.z } },
            input,
            speed * seconds,
            this.terrainModel.bounds
        );
        position.set(next.cameraPosition.x, next.cameraPosition.y, next.cameraPosition.z);
        target.set(next.target.x, next.target.y, next.target.z);
        return true;
    }

    private applySurfaceMaterial(
        mesh: Mesh<BufferGeometry, MeshLambertMaterial>,
        texture: Texture<ImageBitmap> | undefined,
        groundUnderMap = false
    ): void {
        this.disposeSurfaceTexture();
        this.surfaceTexture = texture;
        mesh.material.map = texture ?? null;
        mesh.material.vertexColors = texture === undefined || groundUnderMap;
        mesh.material.defines = groundUnderMap ? { GROUND_UNDER_MAP: '' } : {};
        mesh.material.needsUpdate = true;
        for (const added of this.addedGround.values()) this.colorAddedGround(added);
        this.render();
    }

    private disposeSurfaceTexture(): void {
        if (!this.surfaceTexture) return;
        this.surfaceTexture.dispose();
        this.surfaceTexture.image.close();
        this.surfaceTexture = undefined;
    }

    /** Keeps the orbit target inside the terrain's box, so panning and zooming cannot lose the terrain (FR-CAM-008). */
    private keepTargetOnTerrain(): void {
        if (!this.terrainModel) return;
        const { position } = this.camera;
        const { target } = this.controls;
        const view = { cameraPosition: { x: position.x, y: position.y, z: position.z }, target: { x: target.x, y: target.y, z: target.z } };
        const next = constrainView(view, this.terrainModel.bounds);
        if (next === view) return;
        position.set(next.cameraPosition.x, next.cameraPosition.y, next.cameraPosition.z);
        target.set(next.target.x, next.target.y, next.target.z);
    }

    /**
     * Hides small-object tiles farther from the camera than their `maxDistance`, and lines with a `maxViewDistance`
     * while the camera is farther than that from its target.
     */
    private showNearSmallObjects(): void {
        const { x, y, z } = this.camera.position;
        const viewDistance = this.camera.position.distanceTo(this.controls.target);
        for (const objects of this.layers.values()) {
            for (const object of objects) {
                const tile = this.smallObjectTiles.get(object);
                if (tile) object.visible = isTileInRange(tile, { x, y, z });
                const maxViewDistance = this.maxViewDistances.get(object);
                if (maxViewDistance !== undefined) object.visible = viewDistance <= maxViewDistance;
            }
        }
    }

    /** Keeps the camera above the terrain surface. */
    private clampCameraAboveTerrain(): void {
        if (!this.terrainModel) return;
        const { position } = this.camera;
        const minY = terrainHeightAt(this.terrainModel, position.x, position.z) + MIN_CLEARANCE_M;
        if (position.y < minY) position.y = minY;
    }

    private disposeLayer(id: string): void {
        const old = this.targets.get(id) ?? [];
        this.targets.delete(id);
        this.liftStations.delete(id);
        if (this.hover && old.includes(this.hover.pick.target)) this.setHover(undefined);
        if (this.selection && old.includes(this.selection.pick.target)) {
            this.setSelection(undefined);
            this.selectListeners.forEach((listener) => listener(undefined));
        }
        for (const object of this.layers.get(id) ?? []) disposeObject(this.scene, object);
        this.layers.delete(id);
        const ground = this.addedGround.get(id);
        if (ground) {
            // its material belongs to the terrain
            this.scene.remove(ground);
            ground.geometry.dispose();
            this.addedGround.delete(id);
        }
        this.labelView.show(id, []);
    }

    clear(): void {
        this.disposeTerrain();
        this.render();
    }

    private disposeTerrain(): void {
        for (const id of [...this.layers.keys()]) this.disposeLayer(id);
        this.stencilRef = 0;
        this.disposeSurfaceTexture();
        for (const mesh of this.terrainMeshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        this.terrainMeshes = [];
        this.terrainModel = undefined;
        this.terrainCorners = undefined;
        this.terrainLight.reset();
    }

    /**
     * Moves the orbit target along the view axis onto the terrain in the screen centre, so rotating pivots
     * around the visible ground and panning follows it; the view itself does not change.
     */
    private pivotOnTerrain(): void {
        if (!this.terrainModel) return;
        const { position } = this.camera;
        const { target } = this.controls;
        const hit = intersectTerrain(
            this.terrainModel,
            { x: position.x, y: position.y, z: position.z },
            { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z }
        );
        if (hit && Math.hypot(hit.x - position.x, hit.y - position.y, hit.z - position.z) >= this.controls.minDistance) {
            target.set(hit.x, hit.y, hit.z);
        }
    }

    /** Double tap and drag (FR-CAM-001): rotating pivots around the terrain in the screen centre; a glide stops. */
    private startTapRotate(): void {
        this.stopMoving();
        this.pivotOnTerrain();
    }

    /** Same angles per pixel as the controls' own rotation (a drag over the canvas height turns a full circle). */
    private tapRotate(deltaX: number, deltaY: number): void {
        const height = Math.max(this.renderer.domElement.clientHeight, 1);
        const radiansPerPx = ((2 * Math.PI) / height) * this.controls.rotateSpeed;
        this.controls.rotateLeft(deltaX * radiansPerPx);
        this.controls.rotateUp(deltaY * radiansPerPx);
    }

    /** Holds the terrain point under the pointer (FR-CAM-003); a running glide stops. */
    private startGrab(clientX: number, clientY: number, timeMs: number): void {
        this.stopMoving();
        this.grab = undefined;
        const ray = this.pointerRay(clientX, clientY);
        const point = this.terrainModel && intersectTerrain(this.terrainModel, ray.origin, ray.direction);
        if (!point) return;
        const distance = Math.hypot(point.x - ray.origin.x, point.y - ray.origin.y, point.z - ray.origin.z);
        this.grab = { point, reachM: GRAB_REACH_FACTOR * distance, samples: [{ timeMs, x: 0, z: 0 }] };
    }

    /** Shifts the view so that the grabbed point is under the pointer again. */
    private moveGrab(clientX: number, clientY: number, timeMs: number): void {
        if (!this.grab) return;
        const ray = this.pointerRay(clientX, clientY);
        const shift = grabPanShift(this.grab.point, ray.origin, ray.direction, this.grab.reachM);
        if (!shift) return;
        this.shiftView(shift);
        const last = this.grab.samples.at(-1)!;
        this.grab.samples.push({ timeMs, x: last.x + shift.x, z: last.z + shift.z });
        // a long drag only needs the recent moves for the release speed
        if (this.grab.samples.length > 64) this.grab.samples.splice(0, 32);
    }

    /** After a release in motion, the view glides on and slows down. */
    private endGrab(timeMs: number, released: boolean): void {
        const grab = this.grab;
        this.grab = undefined;
        if (!grab || !released) return;
        const velocity = releaseVelocity(grab.samples, timeMs);
        const distance = this.camera.position.distanceTo(this.controls.target);
        const speed = Math.hypot(velocity.x, velocity.z);
        const scale = Math.min(1, (MAX_GLIDE_SPEED_PER_DISTANCE * distance) / (speed || 1));
        const capped = { x: velocity.x * scale, z: velocity.z * scale };
        this.glideVelocity = isGlideOver(capped, distance) ? undefined : capped;
    }

    private glideOn(seconds: number): boolean {
        if (!this.glideVelocity || seconds <= 0) return false;
        const step = glide(this.glideVelocity, seconds);
        this.shiftView(step.shift);
        const distance = this.camera.position.distanceTo(this.controls.target);
        this.glideVelocity = isGlideOver(step.velocity, distance) ? undefined : step.velocity;
        return true;
    }

    /** The user takes over: neither glide nor centring goes on. */
    private stopMoving(): void {
        this.glideVelocity = undefined;
        this.centring = false;
    }

    private startCentring(): void {
        if (!this.centreIn()) return;
        this.glideVelocity = undefined;
        this.centring = true;
    }

    /**
     * One step of moving the selected flag to the centre of the visible area (FR-CAM-009). The area is asked for in every
     * frame, as the bottom sheet takes its height only after the selection; the flag may move on meanwhile.
     */
    private centreOn(seconds: number): void {
        const area = this.centring ? this.centreIn() : undefined;
        if (!area || !this.selection) {
            this.centring = false;
            return;
        }
        if (seconds <= 0) return;
        const { position } = this.camera;
        const distance = position.distanceTo(this.controls.target);
        const shift = centreShift(this.selection.pick.point, area, FLAG_BELOW_CENTRE_PX, CENTRE_REACH_FACTOR * distance, (x, y) =>
            this.pointerRay(x, y)
        );
        if (!shift) {
            this.centring = false;
            return;
        }
        const { x, z } = position;
        const step = this.reducedMotion() ? shift : approach(shift, seconds);
        this.shiftView(step);
        const left = Math.hypot(shift.x, shift.z);
        const moved = Math.hypot(position.x - x, position.z - z);
        // there, or held back by the edge of the terrain (FR-CAM-008)
        if (this.reducedMotion() || left < CENTRED_PER_DISTANCE * distance || moved < Math.hypot(step.x, step.z) * 0.01)
            this.centring = false;
    }

    /** Moves camera and target together on the ground plane, kept on the terrain (FR-CAM-008). */
    private shiftView(shift: GroundShift): void {
        this.camera.position.x += shift.x;
        this.camera.position.z += shift.z;
        this.controls.target.x += shift.x;
        this.controls.target.z += shift.z;
        this.keepTargetOnTerrain();
        this.clampCameraAboveTerrain();
        // the next pointer ray must start from the moved camera, before the next frame is rendered
        this.camera.updateMatrixWorld();
        this.panned = true;
    }

    /** Ray from the camera through a point of the canvas, in the local frame. */
    private pointerRay(clientX: number, clientY: number): { origin: Vec3; direction: Vec3 } {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ndcX = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
        const ndcY = 1 - ((clientY - rect.top) / Math.max(rect.height, 1)) * 2;
        const { position } = this.camera;
        const through = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
        return {
            origin: { x: position.x, y: position.y, z: position.z },
            direction: { x: through.x - position.x, y: through.y - position.y, z: through.z - position.z },
        };
    }

    /** Grabbing cursor while panning with the left mouse button; with a modifier the controls rotate instead. */
    private showPanCursor(element: HTMLElement): void {
        element.addEventListener('pointerdown', (event) => {
            const modified = event.ctrlKey || event.metaKey || event.shiftKey;
            if (event.pointerType === 'mouse' && event.button === 0 && !modified) element.style.cursor = 'grabbing';
        });
        const reset = (): void => {
            element.style.cursor = '';
        };
        element.addEventListener('pointerup', reset);
        element.addEventListener('pointercancel', reset);
        element.addEventListener('lostpointercapture', reset);
    }

    private resize(): void {
        const { clientWidth, clientHeight } = this.container;
        this.renderer.setSize(clientWidth, clientHeight);
        this.camera.aspect = clientWidth / Math.max(clientHeight, 1);
        this.camera.updateProjectionMatrix();
        for (const objects of this.layers.values()) {
            for (const object of objects) {
                if (object instanceof LineSegments2) object.material.resolution.set(clientWidth, clientHeight);
            }
        }
        for (const line of [...(this.hover?.highlight ?? []), ...(this.selection?.highlight ?? [])]) {
            line.material.resolution.set(clientWidth, clientHeight);
        }
        this.render();
    }

    private render(): void {
        this.keepTargetOnTerrain();
        this.clampCameraAboveTerrain();
        this.fitDepthRange();
        this.showNearSmallObjects();
        const start = performance.now();
        const { clientWidth, clientHeight } = this.container;
        this.labelView.update(this.camera, clientWidth, clientHeight);
        this.renderer.render(this.scene, this.camera);
        if (this.stats) {
            this.stats.frames++;
            this.stats.renderMs += performance.now() - start;
        }
    }

    private restingPixelRatio(): number {
        return Math.min(window.devicePixelRatio, this.maxPixelRatio);
    }

    setMaxPixelRatio(ratio: number): void {
        this.maxPixelRatio = ratio;
        this.setPixelRatio(this.restingPixelRatio());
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

    /** Fits the near and far plane to the camera's height and the terrain, against depth flicker. */
    private fitDepthRange(): void {
        if (!this.terrainModel) return;
        const { position } = this.camera;
        const ground = terrainHeightAt(this.terrainModel, position.x, position.z);
        const { near, far } = depthRange({ x: position.x, y: position.y, z: position.z }, ground, this.terrainModel.bounds);
        // the projection changes only when a plane moves noticeably
        if (Math.abs(near - this.camera.near) < 0.01 * near && Math.abs(far - this.camera.far) < 0.01 * far) return;
        this.camera.near = near;
        this.camera.far = far;
        this.camera.updateProjectionMatrix();
    }

    /** Adds or removes the stats panel when the setting has changed; nothing is measured without it. */
    private toggleStats(): void {
        const visible = this.statsVisible();
        if (visible === (this.stats !== undefined)) return;
        this.stats?.overlay.remove();
        this.stats =
            visible && this.statsContainer
                ? { overlay: new RenderStatsOverlay(this.statsContainer), since: 0, frames: 0, renderMs: 0 }
                : undefined;
    }

    private showStats(time: number): void {
        const stats = this.stats;
        if (!stats || time - stats.since < STATS_INTERVAL_MS) return;
        const { render, memory } = this.renderer.info;
        stats.overlay.show({
            fps: stats.since === 0 ? 0 : (stats.frames * 1000) / (time - stats.since),
            renderMs: stats.frames > 0 ? stats.renderMs / stats.frames : 0,
            drawCalls: render.calls,
            triangles: render.triangles,
            geometries: memory.geometries,
            textures: memory.textures,
            near: this.camera.near,
            far: this.camera.far,
            pixelRatio: this.renderer.getPixelRatio(),
        });
        stats.since = time;
        stats.frames = 0;
        stats.renderMs = 0;
    }
}

function disposeObject(scene: Object3D, object: LayerObject): void {
    scene.remove(object);
    object.geometry.dispose();
    object.material.dispose();
}

/** Converts sRGB vertex colours to the linear space three expects. */
function toLinear(srgb: Float32Array, color: Color): Float32Array {
    const linear = new Float32Array(srgb.length);
    for (let i = 0; i < srgb.length; i += 3) {
        color.setRGB(srgb[i]!, srgb[i + 1]!, srgb[i + 2]!, SRGBColorSpace);
        linear.set([color.r, color.g, color.b], i);
    }
    return linear;
}

const samePoint = (a: Vec3, b: Vec3): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

/** Scales lines by `scale` about the point `from` (0: all at the point, 1: as built). */
function scaleAbout(lines: readonly Object3D[], from: Vec3, scale: number): void {
    for (const line of lines) {
        line.scale.setScalar(scale);
        line.position.set(from.x * (1 - scale), from.y * (1 - scale), from.z * (1 - scale));
    }
}
