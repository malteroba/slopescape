import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { withSnowShading } from '@/adapters/out/three/snow-shading';
import { withTerrainLightFragment, withTerrainLightVertex } from '@/adapters/out/three/terrain-light-shading';

describe('withTerrainLightVertex (ADR-0040)', () => {
    it('passes on the sky of the terrain from its attribute', () => {
        const shader = withTerrainLightVertex(ShaderLib.lambert.vertexShader, 'attribute');

        expect(shader).toContain('attribute float terrainSky;');
        expect(shader.indexOf('vTerrainSky = terrainSky;')).toBeGreaterThan(shader.indexOf('#include <project_vertex>'));
    });

    it('passes on the place in the map at the world position of the vertex', () => {
        const shader = withTerrainLightVertex(ShaderLib.lambert.vertexShader, 'map');

        expect(shader).toContain('vTerrainLightUv = terrainLightBounds.xy + ( modelMatrix * lightPosition ).xz');
        // instances (lift vehicles) take the light at their own place
        expect(shader).toContain('instanceMatrix * lightPosition');
        expect(shader).not.toContain('terrainSky');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withTerrainLightVertex('void main() {}', 'map')).toThrow('project_vertex');
    });
});

describe('withTerrainLightFragment (ADR-0040)', () => {
    it('dims the sun by the shadow and the sky by the occlusion after the lights are summed', () => {
        const shader = withTerrainLightFragment(ShaderLib.lambert.fragmentShader, 'map');

        const sun = shader.indexOf('reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x');
        const sky = shader.indexOf('reflectedLight.indirectDiffuse *= 1.0 - terrainLightStrength.y');
        expect(sun).toBeGreaterThan(shader.indexOf('#include <lights_fragment_end>'));
        expect(sky).toBeGreaterThan(sun);
        expect(sky).toBeLessThan(shader.indexOf('#include <aomap_fragment>'));
    });

    it('finds the edge of the shadow per pixel, and takes the sky from the terrain or the map', () => {
        const terrain = withTerrainLightFragment(ShaderLib.lambert.fragmentShader, 'attribute');
        const objects = withTerrainLightFragment(ShaderLib.lambert.fragmentShader, 'map');

        for (const shader of [terrain, objects]) expect(shader).toContain('sunMargin / max( fwidth( sunMargin )');
        expect(terrain).toContain('( 1.0 - vTerrainSky )');
        expect(objects).toContain('( 1.0 - terrainLight.y )');
    });

    it('works on top of the snow shading', () => {
        const shader = withTerrainLightFragment(withSnowShading(ShaderLib.lambert.fragmentShader), 'map');

        expect(shader).toContain('mix( diffuseColor.rgb, snowColor');
        expect(shader).toContain('reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x');
        expect(shader).toContain('varying vec2 vTerrainLightUv;');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withTerrainLightFragment('void main() {}', 'map')).toThrow('lights_fragment_end');
    });
});
