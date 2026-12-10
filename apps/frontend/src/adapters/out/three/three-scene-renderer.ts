import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DirectionalLight,
    HemisphereLight,
    Mesh,
    MeshLambertMaterial,
    PerspectiveCamera,
    Scene,
    WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

export class ThreeSceneRenderer implements SceneRenderer {
    private readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(50, 1, 10, 200_000);
    private readonly controls: OrbitControls;
    private terrainMesh: Mesh<BufferGeometry, MeshLambertMaterial> | undefined;

    constructor(private readonly container: HTMLElement) {
        this.renderer = new WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        container.appendChild(this.renderer.domElement);

        this.scene.background = new Color(0xbfd9f2);
        this.scene.add(new HemisphereLight(0xffffff, 0x445544, 1.2));
        const sun = new DirectionalLight(0xffffff, 2);
        sun.position.set(-1, 1.2, -0.6);
        this.scene.add(sun);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.zoomToCursor = true;
        this.controls.maxPolarAngle = Math.PI * 0.49;
        this.controls.addEventListener('change', () => this.render());

        new ResizeObserver(() => this.resize()).observe(container);
        this.resize();
        this.renderer.setAnimationLoop(() => {
            if (this.controls.update()) this.render();
        });
    }

    showTerrain(model: TerrainModel, view: ViewState): void {
        this.disposeTerrain();
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(model.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(model.colors, 3));
        geometry.setAttribute('uv', new BufferAttribute(model.uvs, 2));
        geometry.setIndex(new BufferAttribute(model.indices, 1));
        geometry.computeVertexNormals();
        this.terrainMesh = new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true }));
        this.scene.add(this.terrainMesh);

        const extent = Math.max(model.bounds.max.x - model.bounds.min.x, model.bounds.max.z - model.bounds.min.z);
        this.controls.minDistance = 200;
        this.controls.maxDistance = extent * 3;
        this.camera.position.set(view.cameraPosition.x, view.cameraPosition.y, view.cameraPosition.z);
        this.controls.target.set(view.target.x, view.target.y, view.target.z);
        this.controls.update();
        this.render();
    }

    private disposeTerrain(): void {
        if (!this.terrainMesh) return;
        this.scene.remove(this.terrainMesh);
        this.terrainMesh.geometry.dispose();
        this.terrainMesh.material.dispose();
        this.terrainMesh = undefined;
    }

    private resize(): void {
        const { clientWidth, clientHeight } = this.container;
        this.renderer.setSize(clientWidth, clientHeight);
        this.camera.aspect = clientWidth / Math.max(clientHeight, 1);
        this.camera.updateProjectionMatrix();
        this.render();
    }

    private render(): void {
        this.renderer.render(this.scene, this.camera);
    }
}
