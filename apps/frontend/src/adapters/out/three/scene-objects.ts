import type { BufferGeometry, Mesh, MeshLambertMaterial, Object3D } from 'three';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';

export type LayerObject = Mesh<BufferGeometry, MeshLambertMaterial> | LineSegments2;

export function disposeObject(scene: Object3D, object: LayerObject): void {
    scene.remove(object);
    object.geometry.dispose();
    object.material.dispose();
}
