import { describe, expect, it } from 'vitest';
import { type InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { LiftTraffic } from '@/adapters/out/three/lift-traffic';
import { TerrainLightUniforms } from '@/adapters/out/three/terrain-light-shading';
import type { LiftVehicles } from '@/domain/ski/lift-vehicles';

/** One vehicle going back and forth in a flat loop along x at 10 m/s. */
const vehicles: LiftVehicles = {
    mesh: { positions: new Float32Array(9), colors: new Float32Array(9) },
    motion: 'loop',
    paths: [Float32Array.of(0, 0, 0, 0, 0, 100, 0, 0, 0)],
    distances: [Float32Array.of(0, 100, 200)],
    count: 1,
    speedMps: 10,
    phase: 0,
    min: { x: -1, y: -5, z: 0 },
    max: { x: 1, y: 0, z: 100 },
    maxDistance: 1000,
};

function setup(): { traffic: LiftTraffic; scene: Scene; camera: PerspectiveCamera; mesh: () => InstancedMesh } {
    const scene = new Scene();
    const traffic = new LiftTraffic(scene, new TerrainLightUniforms({ shadow: 1, occlusion: 1 }));
    const camera = new PerspectiveCamera(50, 1, 1, 10_000);
    camera.position.set(200, 50, 50);
    camera.lookAt(0, 0, 50);
    return { traffic, scene, camera, mesh: () => scene.children[0] as InstancedMesh };
}

describe('LiftTraffic (FR-FEAT-023)', () => {
    it('moves the vehicles on as the lifts run, facing the way of travel', () => {
        const { traffic, camera, mesh } = setup();
        traffic.show('lifts', [vehicles]);
        const matrix = new Matrix4();

        traffic.update(camera);
        mesh().getMatrixAt(0, matrix);
        expect(new Vector3().setFromMatrixPosition(matrix).z).toBeCloseTo(0);

        traffic.advance(3);
        traffic.update(camera);
        mesh().getMatrixAt(0, matrix);
        expect(new Vector3().setFromMatrixPosition(matrix).z).toBeCloseTo(30);
        expect(new Vector3(1, 0, 0).transformDirection(matrix).z).toBeCloseTo(1);
        expect(matrix.determinant()).toBeCloseTo(1);
    });

    it('shows them only in view and near the camera', () => {
        const { traffic, camera } = setup();
        traffic.show('lifts', [vehicles]);

        traffic.update(camera);
        expect(traffic.inView).toBe(true);

        camera.lookAt(500, 0, 50);
        traffic.update(camera);
        expect(traffic.inView).toBe(false);

        camera.position.set(1500, 50, 50);
        camera.lookAt(0, 0, 50);
        traffic.update(camera);
        expect(traffic.inView).toBe(false);
    });

    it('removes the vehicles of a layer', () => {
        const { traffic, scene, camera } = setup();
        traffic.show('lifts', [vehicles]);
        traffic.show('empty', []);
        traffic.update(camera);

        traffic.remove('lifts');
        traffic.remove('empty');

        expect(scene.children).toHaveLength(0);
        expect(traffic.inView).toBe(false);
    });
});
