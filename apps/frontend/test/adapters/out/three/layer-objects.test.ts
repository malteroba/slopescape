import { describe, expect, it } from 'vitest';
import { type Mesh, type MeshLambertMaterial, Scene } from 'three';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LayerObjects } from '@/adapters/out/three/layer-objects';
import { TemperatureUniforms } from '@/adapters/out/three/temperature-shading';
import { TerrainLightUniforms } from '@/adapters/out/three/terrain-light-shading';
import type { FeatureLayer } from '@/domain/geometry/line-segments';
import { layerGeometry } from '@/domain/layers/layer-geometry';
import type { DrapedSurface } from '@/domain/terrain/draped-surface';

const triangle = { positions: new Float32Array(9), colors: new Float32Array(9) };
const line = (more: Partial<FeatureLayer> = {}): FeatureLayer => ({
    width: 2,
    opacity: 1,
    positions: new Float32Array(6),
    colors: new Float32Array(6),
    ...more,
});
const surface = (): DrapedSurface => ({ ...triangle, indices: Uint32Array.of(0, 1, 2), opacity: 0.5 });
const origin = { x: 0, y: 0, z: 0 };

function setup(): { layers: LayerObjects; scene: Scene; container: { clientWidth: number; clientHeight: number } } {
    const scene = new Scene();
    const container = { clientWidth: 800, clientHeight: 600 };
    return {
        layers: new LayerObjects(scene, new TerrainLightUniforms({ shadow: 1, occlusion: 1 }), new TemperatureUniforms(), container),
        scene,
        container,
    };
}

describe('LayerObjects', () => {
    it('adds the objects of a layer and removes them again', () => {
        const { layers, scene } = setup();

        layers.show('runs', layerGeometry({ surfaces: [surface()], lines: [line()], solids: [triangle] }), 1);
        layers.show('empty', layerGeometry({ lines: [line({ positions: new Float32Array(0) })] }), 2);
        expect(scene.children).toHaveLength(3);
        expect(layers.ids).toEqual(['runs', 'empty']);

        layers.remove('runs');
        expect(scene.children).toHaveLength(0);
        expect(layers.ids).toEqual(['empty']);
    });

    it('draws the layers in their order, and lines on top of the surfaces of a layer', () => {
        const { layers, scene } = setup();

        layers.show('runs', layerGeometry({ surfaces: [surface()], lines: [line()] }), 2);
        layers.show('roads', layerGeometry({ lines: [line()] }), 1);

        const [runSurface, runLine, road] = scene.children.map((object) => object.renderOrder);
        expect(road!).toBeLessThan(runSurface!);
        expect(runSurface!).toBeLessThan(runLine!);
    });

    it('brings lines on the terrain forward by half their width, but not others such as cables', () => {
        const { layers, scene } = setup();

        layers.show('runs', layerGeometry({ lines: [line({ width: 5, onTerrain: true }), line()] }), 1);

        const [onTerrain, cable] = (scene.children as LineSegments2[]).map((object) => object.material);
        expect([onTerrain!.polygonOffset, onTerrain!.polygonOffsetFactor]).toEqual([true, -2.5]);
        expect(cable!.polygonOffset).toBe(false);
    });

    it('pulls solids on the ground towards the camera, more than the surfaces', () => {
        const { layers, scene } = setup();

        layers.show('runs', layerGeometry({ surfaces: [surface()], solids: [{ ...triangle, onGround: true }, triangle] }), 1);

        const materials = (scene.children as Mesh<never, MeshLambertMaterial>[]).map((mesh) => mesh.material);
        const offsets = materials.map((material) => (material.polygonOffset ? material.polygonOffsetFactor : 0));
        expect(offsets[0]!).toBeLessThan(offsets[2]!);
        expect(offsets[1]).toBe(0);
    });

    it('gives every transparent surface a stencil value of its own', () => {
        const { layers, scene } = setup();

        layers.show('runs', layerGeometry({ surfaces: [surface(), surface()] }), 1);

        const refs = (scene.children as Mesh<never, MeshLambertMaterial>[]).map((mesh) => mesh.material.stencilRef);
        expect(new Set(refs).size).toBe(2);
        expect(refs).not.toContain(0);
    });

    it('hides small objects far from the camera and lines in a far view', () => {
        const { layers, scene } = setup();
        const smallObjects = [{ mesh: triangle, min: origin, max: origin, maxDistance: 1000 }];
        layers.show('boulders', layerGeometry({ smallObjects, lines: [line({ maxViewDistance: 5000 })] }), 1);
        const visible = (): boolean[] => scene.children.map((object) => object.visible);

        layers.updateVisibility({ x: 0, y: 500, z: 0 }, 4000);
        expect(visible()).toEqual([true, true]);
        layers.updateVisibility({ x: 0, y: 2000, z: 0 }, 6000);
        expect(visible()).toEqual([false, false]);
    });

    it('adapts the lines to a new canvas size', () => {
        const { layers, scene, container } = setup();
        layers.show('roads', layerGeometry({ lines: [line()] }), 1);

        container.clientWidth = 400;
        layers.resize();

        expect((scene.children[0] as LineSegments2).material.resolution.x).toBe(400);
    });
});
