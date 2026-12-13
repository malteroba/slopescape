import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { creaseCosines, withCreaseShading } from '@/adapters/out/three/crease-shading';

const degrees = (cosine: number): number => (Math.acos(cosine) * 180) / Math.PI;

describe('creaseCosines', () => {
    it('uses the face normal fully at half the crease angle, blending from 5° less', () => {
        const [full, start] = creaseCosines(35);

        expect(degrees(full)).toBeCloseTo(17.5, 6);
        expect(degrees(start)).toBeCloseTo(12.5, 6);
    });

    it.each([0, 4])('keeps the edges ordered for GLSL smoothstep at %i°', (angle) => {
        const [full, start] = creaseCosines(angle);

        expect(full).toBeLessThan(start);
    });
});

describe('withCreaseShading', () => {
    it('blends towards the face normal right after three’s normal chunk of the Lambert shader', () => {
        const shader = withCreaseShading(ShaderLib.lambert.fragmentShader);

        expect(shader).toContain('uniform vec2 creaseCosines;\nvoid main() {');
        expect(shader.indexOf('faceNormal')).toBeGreaterThan(shader.indexOf('#include <normal_fragment_begin>'));
        expect(shader.indexOf('faceNormal')).toBeLessThan(shader.indexOf('#include <normal_fragment_maps>'));
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withCreaseShading('void main() {}')).toThrow('normal_fragment_begin');
    });
});
