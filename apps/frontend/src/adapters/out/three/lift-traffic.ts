import {
    Box3,
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    DynamicDrawUsage,
    Frustum,
    InstancedMesh,
    Matrix4,
    MeshLambertMaterial,
    type PerspectiveCamera,
    type Scene,
    Vector3,
} from 'three';
import { type LiftVehicles, PLACE_SIZE, placeVehicles } from '@/domain/ski/lift-vehicles';
import type { TerrainLightUniforms } from './terrain-light-shading';
import { toLinear } from './vertex-colors';

interface MovingLift {
    vehicles: LiftVehicles;
    box: Box3;
    mesh: InstancedMesh<BufferGeometry, MeshLambertMaterial>;
    places: Float32Array;
}

/**
 * The chairs and cabins of the lifts (FR-FEAT-023, ADR-0048), one instanced mesh per lift. Only lifts in view and near
 * the camera are placed and drawn; all others cost a box test per rendered frame.
 */
export class LiftTraffic {
    private readonly layers = new Map<string, MovingLift[]>();
    /** Seconds the lifts have been running. */
    private clock = 0;
    private readonly frustum = new Frustum();
    private readonly viewProjection = new Matrix4();
    private readonly cameraPosition = new Vector3();

    constructor(
        private readonly scene: Scene,
        private readonly light: TerrainLightUniforms
    ) {}

    /** Whether the last update placed any vehicle, so that the scene has to be rendered again as they move. */
    get inView(): boolean {
        for (const lifts of this.layers.values()) if (lifts.some(({ mesh }) => mesh.visible)) return true;
        return false;
    }

    /** Adds the vehicles of a layer that is not shown yet. */
    show(id: string, vehicles: readonly LiftVehicles[]): void {
        if (vehicles.length === 0) return;
        const lifts = vehicles.map((lift) => this.movingLift(lift));
        this.layers.set(id, lifts);
        this.scene.add(...lifts.map(({ mesh }) => mesh));
    }

    remove(id: string): void {
        for (const { mesh } of this.layers.get(id) ?? []) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
            mesh.dispose();
        }
        this.layers.delete(id);
    }

    /** Lets the lifts run on; the vehicles move with the next `update`. */
    advance(seconds: number): void {
        this.clock += seconds;
    }

    /** Places the vehicles for the coming frame and hides those of lifts out of view or too far away. */
    update(camera: PerspectiveCamera): void {
        if (this.layers.size === 0) return;
        camera.updateMatrixWorld();
        this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
        this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        for (const lifts of this.layers.values()) for (const lift of lifts) this.place(lift);
    }

    private place({ vehicles, box, mesh, places }: MovingLift): void {
        mesh.visible = box.distanceToPoint(this.cameraPosition) <= vehicles.maxDistance && this.frustum.intersectsBox(box);
        if (!mesh.visible) return;
        mesh.count = placeVehicles(vehicles, this.clock, places);
        const matrices = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
            const [x, y, z, dx, dz] = places.subarray(i * PLACE_SIZE, (i + 1) * PLACE_SIZE) as unknown as [
                number,
                number,
                number,
                number,
                number,
            ];
            // turned about the vertical axis, so that +x of the vehicle points along the way; columns of a 4 × 4 matrix
            matrices.set([dx, 0, dz, 0, 0, 1, 0, 0, -dz, 0, dx, 0, x, y, z, 1], i * 16);
        }
        mesh.instanceMatrix.needsUpdate = true;
    }

    private movingLift(vehicles: LiftVehicles): MovingLift {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(vehicles.mesh.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(toLinear(vehicles.mesh.colors), 3));
        // solids have no underside; hanging in the air they are seen from below too
        const material = this.light.applyTo(new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide }));
        const mesh = new InstancedMesh(geometry, material, vehicles.count);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        // tested against the box of the whole way in `place`
        mesh.frustumCulled = false;
        mesh.visible = false;
        const { min, max } = vehicles;
        const box = new Box3(new Vector3(min.x, min.y, min.z), new Vector3(max.x, max.y, max.z));
        return { vehicles, box, mesh, places: new Float32Array(vehicles.count * PLACE_SIZE) };
    }
}
