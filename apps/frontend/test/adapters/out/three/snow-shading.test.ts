import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { snowSlopeCosines, withSnowShading } from '@/adapters/out/three/snow-shading';

describe('withSnowShading', () => {
    it('mixes the snow into the colour after the face normal is known and before the lighting', () => {
        const shader = withSnowShading(ShaderLib.lambert.fragmentShader);

        const snow = shader.indexOf('mix( diffuseColor.rgb, snowColor');
        expect(snow).toBeGreaterThan(shader.indexOf('#include <normal_fragment_begin>'));
        expect(snow).toBeLessThan(shader.indexOf('#include <lights_fragment_begin>'));
        expect(shader).toContain('uniform vec3 snowColor;');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withSnowShading('void main() {}')).toThrow('normal_fragment_begin');
    });
});

describe('snowSlopeCosines', () => {
    it('orders the edges for GLSL smoothstep: steep (no snow) below flat (full snow)', () => {
        const [none, full] = snowSlopeCosines({ amount: 1, color: [1, 1, 1], fullBelowDegrees: 25, noneAboveDegrees: 50 });

        expect(none).toBeCloseTo(Math.cos((50 * Math.PI) / 180), 9);
        expect(full).toBeCloseTo(Math.cos((25 * Math.PI) / 180), 9);
        expect(none).toBeLessThan(full);
    });
});
