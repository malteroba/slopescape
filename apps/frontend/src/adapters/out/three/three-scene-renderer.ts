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
    MeshStandardMaterial,
    NotEqualStencilFunc,
    PerspectiveCamera,
    ReplaceStencilOp,
    SRGBColorSpace,
    Scene,
    Texture,
    WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { FeatureScene, SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import { flyView, isFlyInputIdle } from '@/domain/camera-fly';
import type { PisteSurface } from '@/domain/piste-surfaces';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain-model';
import { intersectTerrain } from '@/domain/terrain-raycast';
import { type ViewState, terrainDiagonal } from '@/domain/view-state';
import { KeyboardFlyInput } from './keyboard-fly-input';

const SKY_COLOR = 0xbfd9f2;
const BASE_COLOR = 0x3a3a3a;
const MIN_CLEARANCE_M = 30;
const MAX_PIXEL_RATIO = 2;
/** Keyboard fly speed in metres per second per metre of camera-target distance (moves faster when zoomed out). */
const FLY_SPEED_PER_DISTANCE = 0.6;
const FLY_FAST_FACTOR = 3;
/** Caps a frame's time step so a stalled tab does not jump the camera. */
const MAX_FRAME_SECONDS = 0.1;

export class ThreeSceneRenderer implements SceneRenderer {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(45, 1, 1, 100_000);
    private readonly controls: OrbitControls;
    private readonly sun = new DirectionalLight(0xffffff, 2.5);
    private terrainMeshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
    private terrainModel: TerrainModel | undefined;
    private featureLines: LineSegments2[] = [];
    private pisteSurfaces: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
    private surfaceTexture: Texture<ImageBitmap> | undefined;
    private readonly flyInput = new KeyboardFlyInput(window);
    private lastFrameTime: number | undefined;

    constructor(private readonly container: HTMLElement) {
        // the stencil buffer keeps overlapping piste triangles from darkening each other
        this.renderer = new WebGLRenderer({ antialias: true, stencil: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
        container.appendChild(this.renderer.domElement);

        this.scene.background = new Color(SKY_COLOR);
        this.scene.add(new HemisphereLight(0xffffff, 0x445544, 1.2));
        // from the north-west (-x, -z) at 45° elevation
        this.sun.position.set(-1, Math.SQRT2, -1).normalize();
        this.scene.add(this.sun);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
        this.controls.enableDamping = true;
        this.controls.zoomToCursor = true;
        this.controls.screenSpacePanning = false;
        this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
        this.controls.minDistance = 100;
        this.controls.addEventListener('change', () => this.render());
        this.controls.addEventListener('start', () => this.pivotOnTerrain());
        this.showPanCursor(this.renderer.domElement);

        new ResizeObserver(() => this.resize()).observe(container);
        this.resize();
        this.renderer.setAnimationLoop((time) => {
            const flew = this.fly(time);
            if (this.controls.update() || flew) this.render();
        });
    }

    showTerrain(model: TerrainModel, view: ViewState): void {
        this.disposeTerrain();
        const surface = new BufferGeometry();
        surface.setAttribute('position', new BufferAttribute(model.positions, 3));
        surface.setAttribute('color', new BufferAttribute(model.colors, 3));
        surface.setAttribute('uv', new BufferAttribute(model.uvs, 2));
        surface.setIndex(new BufferAttribute(model.indices, 1));
        surface.computeVertexNormals();

        const base = new BufferGeometry();
        base.setAttribute('position', new BufferAttribute(model.base.positions, 3));
        base.setIndex(new BufferAttribute(model.base.indices, 1));
        base.computeVertexNormals();

        this.terrainMeshes = [
            // pushed back in the depth buffer so that the pistes and lifts on the surface stay visible
            new Mesh(
                surface,
                new MeshStandardMaterial({
                    vertexColors: true,
                    roughness: 1,
                    polygonOffset: true,
                    polygonOffsetFactor: 1,
                    polygonOffsetUnits: 1,
                })
            ),
            new Mesh(base, new MeshStandardMaterial({ color: BASE_COLOR, roughness: 1, flatShading: true })),
        ];
        this.scene.add(...this.terrainMeshes);
        this.terrainModel = model;

        const diagonal = terrainDiagonal(model);
        this.camera.far = diagonal * 4;
        this.camera.updateProjectionMatrix();
        this.controls.maxDistance = diagonal * 2;
        this.scene.fog = new Fog(SKY_COLOR, diagonal * 1.5, diagonal * 4);
        this.setView(view);
    }

    async setSurface(appearance: SurfaceAppearance): Promise<void> {
        const mesh = this.terrainMeshes[0];
        if (!mesh) return;
        if (appearance.kind === 'vertex-colors') {
            mesh.geometry.setAttribute('color', new BufferAttribute(appearance.colors, 3));
            this.applySurfaceMaterial(mesh, undefined);
            return;
        }
        // ImageBitmaps ignore WebGL's UNPACK_FLIP_Y, so flip while decoding (v = 1 is the northern edge)
        const bitmap = await createImageBitmap(appearance.image, { imageOrientation: 'flipY' });
        if (this.terrainMeshes[0] !== mesh) {
            bitmap.close();
            return;
        }
        const texture = new Texture(bitmap);
        texture.flipY = false;
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        texture.needsUpdate = true;
        this.applySurfaceMaterial(mesh, texture);
    }

    showFeatures({ lines, surfaces }: FeatureScene): void {
        this.disposeFeatures();
        surfaces.forEach((surface, i) => this.showPisteSurface(surface, i + 1));
        const color = new Color();
        lines.forEach((layer, i) => {
            if (layer.positions.length === 0) return;
            const geometry = new LineSegmentsGeometry();
            geometry.setPositions(layer.positions);
            geometry.setColors(toLinear(layer.colors, color));
            const material = new LineMaterial({ linewidth: layer.width, vertexColors: true });
            if (layer.opacity < 1) {
                // drawn after the surfaces; joints of overlapping segments are blended only once
                const ref = surfaces.length + i + 1;
                Object.assign(material, {
                    transparent: true,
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
            line.renderOrder = surfaces.length + i + 1;
            this.featureLines.push(line);
        });
        if (this.featureLines.length > 0) this.scene.add(...this.featureLines);
        this.render();
    }

    /**
     * Transparent triangles on the terrain. Every pixel is blended at most once per surface (stencil value `ref`),
     * so overlapping runs keep their opacity.
     */
    private showPisteSurface(surface: PisteSurface, ref: number): void {
        if (surface.positions.length === 0) return;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(surface.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(surface.colors, new Color()), 3));
        geometry.computeVertexNormals();
        const material = new MeshStandardMaterial({
            vertexColors: true,
            transparent: true,
            opacity: surface.opacity,
            depthWrite: false,
            roughness: 1,
            side: DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            stencilWrite: true,
            stencilRef: ref,
            stencilFunc: NotEqualStencilFunc,
            stencilZPass: ReplaceStencilOp,
        });
        const mesh = new Mesh(geometry, material);
        mesh.renderOrder = ref;
        this.pisteSurfaces.push(mesh);
        this.scene.add(mesh);
    }

    setView(view: ViewState): void {
        this.camera.position.set(view.cameraPosition.x, view.cameraPosition.y, view.cameraPosition.z);
        this.controls.target.set(view.target.x, view.target.y, view.target.z);
        this.controls.update();
        this.render();
    }

    /** Applies the keyboard fly input for the time elapsed since the last frame; returns whether the camera moved. */
    private fly(time: number): boolean {
        const seconds = this.lastFrameTime === undefined ? 0 : Math.min((time - this.lastFrameTime) / 1000, MAX_FRAME_SECONDS);
        this.lastFrameTime = time;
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

    private applySurfaceMaterial(mesh: Mesh<BufferGeometry, MeshStandardMaterial>, texture: Texture<ImageBitmap> | undefined): void {
        this.disposeSurfaceTexture();
        this.surfaceTexture = texture;
        mesh.material.map = texture ?? null;
        mesh.material.vertexColors = texture === undefined;
        mesh.material.needsUpdate = true;
        this.render();
    }

    private disposeSurfaceTexture(): void {
        if (!this.surfaceTexture) return;
        this.surfaceTexture.dispose();
        this.surfaceTexture.image.close();
        this.surfaceTexture = undefined;
    }

    /** Keeps the camera above the terrain surface. */
    private clampCameraAboveTerrain(): void {
        if (!this.terrainModel) return;
        const { position } = this.camera;
        const minY = terrainHeightAt(this.terrainModel, position.x, position.z) + MIN_CLEARANCE_M;
        if (position.y < minY) position.y = minY;
    }

    private disposeFeatures(): void {
        for (const line of this.featureLines) {
            this.scene.remove(line);
            line.geometry.dispose();
            line.material.dispose();
        }
        this.featureLines = [];
        for (const mesh of this.pisteSurfaces) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        this.pisteSurfaces = [];
    }

    private disposeTerrain(): void {
        this.disposeFeatures();
        this.disposeSurfaceTexture();
        for (const mesh of this.terrainMeshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        this.terrainMeshes = [];
        this.terrainModel = undefined;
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
        for (const line of this.featureLines) line.material.resolution.set(clientWidth, clientHeight);
        this.render();
    }

    private render(): void {
        this.clampCameraAboveTerrain();
        this.renderer.render(this.scene, this.camera);
    }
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
