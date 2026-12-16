import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { withFacetShade } from '@/adapters/out/three/facet-shade';
import { withGroundUnderMap } from '@/adapters/out/three/ground-under-map';

describe('withFacetShade', () => {
    it('passes the facet shade to the fragment shader and multiplies the colour after map and vertex colours', () => {
        const shader = {
            vertexShader: ShaderLib.lambert.vertexShader,
            fragmentShader: withGroundUnderMap(ShaderLib.lambert.fragmentShader),
        } as Parameters<typeof withFacetShade>[0];

        withFacetShade(shader);

        expect(shader.vertexShader).toContain('attribute float facetShade;');
        expect(shader.vertexShader).toContain('vFacetShade = facetShade;');
        const fragment = shader.fragmentShader;
        const multiply = fragment.indexOf('diffuseColor.rgb *= vFacetShade;');
        expect(multiply).toBeGreaterThan(fragment.indexOf('GROUND_UNDER_MAP'));
        expect(multiply).toBeGreaterThan(fragment.indexOf('#include <color_fragment>'));
        expect(multiply).toBeLessThan(fragment.indexOf('#include <alphamap_fragment>'));
    });

    it('fails loudly for an unexpected shader', () => {
        const shader = { vertexShader: 'void main() {}', fragmentShader: 'void main() {}' } as Parameters<typeof withFacetShade>[0];
        expect(() => withFacetShade(shader)).toThrow('alphamap_fragment');
    });
});
