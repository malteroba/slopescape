import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Mesh,
    MeshLambertMaterial,
    NotEqualStencilFunc,
    type Object3D,
    ReplaceStencilOp,
    type Scene,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import { isTileInRange } from '@/domain/geometry/small-objects';
import type { SolidMesh, SolidTile } from '@/domain/geometry/solid-mesh';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { Vec3 } from '@/domain/shared/geo';
import type { DrapedSurface } from '@/domain/terrain/draped-surface';
import { type LayerObject, disposeObject } from './scene-objects';
import { applySnowShading } from './snow-shading';
import type { TerrainLightUniforms } from './terrain-light-shading';
import { toLinear } from './vertex-colors';

/** Render orders reserved for each layer, more than one has surfaces and lines. */
const RENDER_ORDERS_PER_LAYER = 100;
/** Stencil values are 8 bit; 0 is the cleared buffer. */
const MAX_STENCIL_REF = 255;

/** The meshes and lines of the map layers in the scene. */
export class LayerObjects {
    private readonly layers = new Map<string, LayerObject[]>();
    /** Last stencil value handed out; every transparent surface and line gets its own (see `nextStencilRef`). */
    private stencilRef = 0;
    /** Render order handed out last to a surface or line; starts at the layer's own range (`show`). */
    private renderOrder = 0;
    /** Meshes of small-object tiles, shown only near the camera (NFR-PERF-005). */
    private readonly smallObjectTiles = new WeakMap<Object3D, SolidTile>();
    /** Lines hidden while the camera is farther than this from its target (`FeatureLayer.maxViewDistance`). */
    private readonly maxViewDistances = new WeakMap<Object3D, number>();

    constructor(
        private readonly scene: Scene,
        private readonly light: TerrainLightUniforms,
        /** Its size is the resolution of the lines. */
        private readonly container: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>
    ) {}

    get ids(): string[] {
        return [...this.layers.keys()];
    }

    /** Adds the objects of a layer that is not shown yet. */
    show(id: string, { lines, surfaces, solids, smallObjects }: LayerGeometry, drawOrder: number): void {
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
    }

    remove(id: string): void {
        for (const object of this.layers.get(id) ?? []) disposeObject(this.scene, object);
        this.layers.delete(id);
    }

    /** All layers are gone: starts counting the stencil values anew. */
    resetStencil(): void {
        this.stencilRef = 0;
    }

    /**
     * Hides small-object tiles farther from the camera than their `maxDistance`, and lines with a `maxViewDistance`
     * while the camera is farther than that from its target (`viewDistance`).
     */
    updateVisibility(camera: Vec3, viewDistance: number): void {
        for (const objects of this.layers.values()) {
            for (const object of objects) {
                const tile = this.smallObjectTiles.get(object);
                if (tile) object.visible = isTileInRange(tile, camera);
                const maxViewDistance = this.maxViewDistances.get(object);
                if (maxViewDistance !== undefined) object.visible = viewDistance <= maxViewDistance;
            }
        }
    }

    resize(): void {
        const { clientWidth, clientHeight } = this.container;
        for (const objects of this.layers.values()) {
            for (const object of objects) {
                if (object instanceof LineSegments2) object.material.resolution.set(clientWidth, clientHeight);
            }
        }
    }

    /** Opaque, flat-shaded blocks standing on the terrain. */
    private solidMesh(solid: SolidMesh): Mesh<BufferGeometry, MeshLambertMaterial> {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(solid.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(solid.colors), 3));
        if (solid.indices) geometry.setIndex(new BufferAttribute(solid.indices, 1));
        // flat shading takes the normal of each triangle in the shader; vertex normals would only cost memory
        const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
        if (solid.snow) applySnowShading(material, solid.snow);
        if (solid.onGround) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        return new Mesh(geometry, this.withTerrainLight(material));
    }

    /**
     * Transparent triangles on the terrain. Every pixel is blended at most once per surface (own stencil value),
     * so overlapping runs keep their opacity.
     */
    private surfaceMesh(surface: DrapedSurface): Mesh<BufferGeometry, MeshLambertMaterial> {
        const ref = this.nextStencilRef();
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(surface.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(surface.colors), 3));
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
        geometry.setColors(toLinear(layer.colors));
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

    /** Lights a material on the terrain with the baked light of the ground below it (ADR-0040), on top of its own shading. */
    private withTerrainLight(material: MeshLambertMaterial): MeshLambertMaterial {
        const ownShading = material.onBeforeCompile.bind(material);
        const ownKey = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer): void => {
            ownShading(shader, renderer);
            this.light.apply(shader, 'map');
        };
        material.customProgramCacheKey = (): string => `terrain-light-map ${ownKey}`;
        return material;
    }

    /** Wraps after 255 objects. */
    private nextStencilRef(): number {
        this.stencilRef = (this.stencilRef % MAX_STENCIL_REF) + 1;
        return this.stencilRef;
    }
}
