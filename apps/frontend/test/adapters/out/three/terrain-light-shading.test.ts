import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { withSnowShading } from '@/adapters/out/three/snow-shading';
import { withTerrainLightFragment, withTerrainLightVertex } from '@/adapters/out/three/terrain-light-shading';

describe('withTerrainLightVertex (ADR-0040)', () => {
    it('passes the terrain attribute on', () => {
        const shader = withTerrainLightVertex(ShaderLib.lambert.vertexShader, 'attribute');

        expect(shader).toContain('attribute vec2 terrainLight;');
        expect(shader.indexOf('vTerrainLight = terrainLight;')).toBeGreaterThan(shader.indexOf('#include <project_vertex>'));
    });

    it('looks the light up in the map at the world position of the vertex', () => {
        const shader = withTerrainLightVertex(ShaderLib.lambert.vertexShader, 'map');

        expect(shader).toContain('uniform sampler2D terrainLightMap;');
        expect(shader).toContain('texture2D( terrainLightMap');
        expect(shader).toContain('modelMatrix * lightPosition');
        // instances (lift vehicles) take the light at their own place
        expect(shader).toContain('instanceMatrix * lightPosition');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withTerrainLightVertex('void main() {}', 'map')).toThrow('project_vertex');
    });
});

describe('withTerrainLightFragment (ADR-0040)', () => {
    it('dims the sun by the shadow and the sky by the occlusion after the lights are summed', () => {
        const shader = withTerrainLightFragment(ShaderLib.lambert.fragmentShader);

        const sun = shader.indexOf('reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x');
        const sky = shader.indexOf('reflectedLight.indirectDiffuse *= 1.0 - terrainLightStrength.y');
        expect(sun).toBeGreaterThan(shader.indexOf('#include <lights_fragment_end>'));
        expect(sky).toBeGreaterThan(sun);
        expect(sky).toBeLessThan(shader.indexOf('#include <aomap_fragment>'));
    });

    it('works on top of the snow shading', () => {
        const shader = withTerrainLightFragment(withSnowShading(ShaderLib.lambert.fragmentShader));

        expect(shader).toContain('mix( diffuseColor.rgb, snowColor');
        expect(shader).toContain('reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x');
        expect(shader).toContain('varying vec2 vTerrainLight;');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withTerrainLightFragment('void main() {}')).toThrow('lights_fragment_end');
    });
});
