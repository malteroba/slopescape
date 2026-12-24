import { describe, expect, it } from 'vitest';
import { Mesh, Scene } from 'three';
import { TerrainLightUniforms } from '@/adapters/out/three/terrain-light-shading';
import { TerrainSurface } from '@/adapters/out/three/terrain-surface';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';

const model = buildTerrainModel(
    {
        bbox: { minLon: 9.85, minLat: 47.29, maxLon: 9.87, maxLat: 47.31 },
        width: 3,
        height: 3,
        values: new Float32Array(9).fill(1500),
        minElevation: 1500,
        maxElevation: 1500,
    },
    new HypsometricPalette()
);
/** One triangle above the middle of the terrain. */
const ground = Float32Array.from([0, 1510, 0, 0, 1510, 5, 5, 1510, 0]);

function shown(): { scene: Scene; surface: TerrainSurface; meshes: () => Mesh[] } {
    const scene = new Scene();
    const surface = new TerrainSurface(
        scene,
        new TerrainLightUniforms({ shadow: 1, occlusion: 1 }),
        30,
        () => 1,
        () => undefined
    );
    surface.show(model);
    return { scene, surface, meshes: () => scene.children.filter((child): child is Mesh => child instanceof Mesh) };
}

describe('TerrainSurface: added ground (FR-FEAT-022)', () => {
    it('draws it with the material and the colours of the terrain, also after these change', async () => {
        const { surface, meshes } = shown();
        const [terrain] = meshes();
        surface.addGround('roads', ground);
        const added = meshes().at(-1)!;
        const firstColor = (): number[] => [...added.geometry.getAttribute('color').array.slice(0, 3)];

        expect(added.material).toBe(terrain!.material);
        expect(firstColor()).toEqual([...model.colors.slice(0, 3)]);

        await surface.setAppearance({ kind: 'vertex-colors', colors: new Float32Array(model.colors.length).fill(0.25) });
        expect(firstColor()).toEqual([0.25, 0.25, 0.25]);
    });

    it('goes with its layer or with the terrain', () => {
        const { surface, meshes } = shown();
        const before = meshes().length;
        surface.addGround('roads', ground);
        surface.addGround('runs', ground);
        expect(meshes()).toHaveLength(before + 2);

        surface.removeGround('roads');
        expect(meshes()).toHaveLength(before + 1);
        surface.dispose();
        expect(meshes()).toHaveLength(0);
    });
});
