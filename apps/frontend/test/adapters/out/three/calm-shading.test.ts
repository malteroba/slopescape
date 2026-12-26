import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { withCalmNormals, withCalmShading } from '@/adapters/out/three/calm-shading';
import { withCreaseShading } from '@/adapters/out/three/crease-shading';

describe('withCalmNormals', () => {
    it('passes the normals on in view space', () => {
        const shader = withCalmNormals(ShaderLib.lambert.vertexShader);

        expect(shader).toContain('attribute vec3 calmNormal;\nvarying vec3 vCalmNormal;\nvoid main() {');
        expect(shader).toContain('vCalmNormal = normalMatrix * calmNormal;');
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withCalmNormals('void main() {}')).toThrow('project_vertex');
    });
});

describe('withCalmShading', () => {
    it('turns the normal after the crease shading and before the lights', () => {
        const shader = withCalmShading(withCreaseShading(ShaderLib.lambert.fragmentShader));

        expect(shader).toContain('uniform float calmShare;');
        expect(shader.indexOf('float calm =')).toBeGreaterThan(shader.indexOf('faceNormal'));
        expect(shader.indexOf('float calm =')).toBeLessThan(shader.indexOf('#include <lights_fragment_begin>'));
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withCalmShading('void main() {}')).toThrow('normal_fragment_maps');
    });
});
