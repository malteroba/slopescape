import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeshLambertMaterial } from 'three';
import { Mesh, NoColorSpace, SRGBColorSpace, Scene } from 'three';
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
        { creaseAngleDegrees: 30, calmShare: 0.75 },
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

describe('TerrainSurface: land cover (ADR-0050)', () => {
    afterEach(() => vi.unstubAllGlobals());
    const bitmap = (): ImageBitmap => ({ width: 1, height: 1, close: vi.fn() }) as unknown as ImageBitmap;

    it('takes the image as shares, not as sRGB colours, over the colours of the ground', async () => {
        vi.stubGlobal('createImageBitmap', async () => bitmap());
        const { surface, meshes } = shown();
        const [terrain] = meshes();
        const material = terrain!.material as MeshLambertMaterial;
        const image = bitmap();

        await surface.setAppearance({
            kind: 'land-cover',
            image,
            colors: { scrub: 0xff0000, forest: 0x00ff00, glacier: 0x0000ff },
            groundColors: new Float32Array(model.positions.length).fill(1),
        });

        expect(material.map?.colorSpace).toBe(NoColorSpace);
        expect(material.vertexColors).toBe(true);
        expect(material.defines).toHaveProperty('LAND_COVER');
        expect(terrain!.geometry.getAttribute('color').getX(0)).toBeCloseTo(1);
        expect(image.close).toHaveBeenCalled();

        await surface.setAppearance({ kind: 'image', image: new Blob() });

        expect(material.map?.colorSpace).toBe(SRGBColorSpace);
        expect(material.vertexColors).toBe(false);
        expect(material.defines).not.toHaveProperty('LAND_COVER');
    });
});
