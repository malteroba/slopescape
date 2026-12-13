import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { withGroundUnderMap } from '@/adapters/out/three/ground-under-map';

describe('withGroundUnderMap', () => {
    it('lays the map over the vertex colours only with GROUND_UNDER_MAP defined', () => {
        const shader = withGroundUnderMap(ShaderLib.lambert.fragmentShader);

        expect(shader).toContain('#ifdef GROUND_UNDER_MAP');
        expect(shader).toContain('vColor.rgb * ( 1.0 - cover.a ) + cover.rgb');
        expect(shader).toMatch(/#ifndef GROUND_UNDER_MAP\s+#include <color_fragment>\s+#endif/);
        expect(shader).toMatch(/#else\s+#include <map_fragment>\s+#endif/);
    });

    it('rejects shaders without the map and colour chunks', () => {
        expect(() => withGroundUnderMap('void main() {}')).toThrow(/map_fragment/);
    });
});
