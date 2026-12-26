import { describe, expect, it } from 'vitest';
import { ShaderChunk, ShaderLib } from 'three';
import { createHaze, updateHaze } from '@/adapters/out/three/haze-shading';

describe('createHaze', () => {
    it('carries start and reach in the uniforms of three’s linear fog', () => {
        const haze = createHaze(0xb4cce6, { startM: 1500, reachM: 13_000 });

        expect(haze.color.getHex()).toBe(0xb4cce6);
        expect(haze).toMatchObject({ near: 1500, far: 13_000 });
    });

    it('replaces the curve for all materials', () => {
        createHaze(0xffffff, { startM: 0, reachM: 1 });

        expect(ShaderChunk.fog_fragment).toContain('exp( - max( vFogDepth - fogNear, 0.0 ) / fogFar )');
        for (const { fragmentShader } of [ShaderLib.lambert, ShaderLib.basic]) expect(fragmentShader).toContain('#include <fog_fragment>');
    });

    it('declares what the replaced chunk reads', () => {
        for (const name of ['vFogDepth', 'fogNear', 'fogFar', 'fogColor']) expect(ShaderChunk.fog_pars_fragment).toContain(name);
    });
});

describe('updateHaze', () => {
    it('moves start and reach, keeping the colour', () => {
        const haze = createHaze(0xb4cce6, { startM: 1500, reachM: 13_000 });

        updateHaze(haze, { startM: 20_000, reachM: 32_000 });

        expect(haze).toMatchObject({ near: 20_000, far: 32_000 });
        expect(haze.color.getHex()).toBe(0xb4cce6);
    });
});
