import { describe, expect, it } from 'vitest';
import { Color, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { LandCoverUniforms, withLandCover } from '@/adapters/out/three/land-cover-shading';
import { snowCover } from '@/domain/map-features/snow';

describe('withLandCover (ADR-0050)', () => {
    it('lays the land cover over the vertex colours only with LAND_COVER defined', () => {
        const shader = withLandCover(ShaderLib.lambert.fragmentShader);

        expect(shader).toMatch(/#ifdef LAND_COVER\s+uniform vec3 landCoverColors/);
        expect(shader).toMatch(
            /#ifdef LAND_COVER\s+diffuseColor\.rgb \*= withLandCover\( vColor\.rgb \);\s+#else\s+#include <map_fragment>\s+#endif/
        );
        expect(shader).toMatch(/#ifndef LAND_COVER\s+#include <color_fragment>\s+#endif/);
    });

    it('lays the snow of the canopy on the forests by the slope of the face, before the lighting (FR-FEAT-009)', () => {
        const shader = withLandCover(ShaderLib.lambert.fragmentShader);

        const snow = shader.indexOf('forestShare * snowShare( normal )');
        expect(snow).toBeGreaterThan(shader.indexOf('#include <normal_fragment_begin>'));
        expect(snow).toBeLessThan(shader.indexOf('#include <lights_fragment_begin>'));
    });

    it('rejects shaders without the map and colour chunks', () => {
        expect(() => withLandCover('void main() {}')).toThrow(/map_fragment/);
    });
});

describe('LandCoverUniforms', () => {
    it('gives the shader the colours in the order of the image channels, also when set later', () => {
        const shader = { uniforms: {}, fragmentShader: ShaderLib.lambert.fragmentShader } as WebGLProgramParametersWithUniforms;
        const landCover = new LandCoverUniforms();
        landCover.apply(shader);

        landCover.set({ scrub: 0xff0000, forest: 0x00ff00, glacier: 0x0000ff }, snowCover(0.25, 0xffffff));

        expect(shader.uniforms.landCoverColors!.value).toEqual([new Color(0xff0000), new Color(0x00ff00), new Color(0x0000ff)]);
        expect(shader.uniforms.snowAmount!.value).toBe(0.25);
        expect(shader.uniforms.snowColor!.value).toEqual(new Color(0xffffff));
    });
});
