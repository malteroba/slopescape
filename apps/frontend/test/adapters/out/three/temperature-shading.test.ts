import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { TemperatureUniforms, shaderPoints, withTemperatureColors, withTemperatureHeight } from '@/adapters/out/three/temperature-shading';

const temperatures = [
    { elevationM: 1000, celsius: 5 },
    { elevationM: 2000, celsius: -1 },
];

describe('temperature shading (FR-TEX-008)', () => {
    it('colours the ground before the lighting and draws the line at 0 °C after it', () => {
        const shader = withTemperatureColors(ShaderLib.lambert.fragmentShader);
        const lighting = shader.indexOf('#include <lights_fragment_begin>');

        expect(shader.indexOf('texture2D( temperatureScale')).toBeGreaterThan(shader.indexOf('#include <color_fragment>'));
        expect(shader.indexOf('texture2D( temperatureScale')).toBeLessThan(lighting);
        expect(shader.indexOf('float pixels')).toBeGreaterThan(lighting);
    });

    it('fails loudly for an unexpected shader', () => {
        expect(() => withTemperatureHeight('void main() {}')).toThrow('project_vertex');
        expect(() => withTemperatureColors('void main() {}')).toThrow('lights_lambert_fragment');
    });

    it('goes on above the highest point as between the last two', () => {
        const points = shaderPoints(temperatures);

        expect(points).toHaveLength(8);
        expect(points[2]).toEqual({ elevationM: 3000, celsius: -7 });
    });

    it('follows the vertical exaggeration and disappears without temperatures', () => {
        const temperature = new TemperatureUniforms();
        const { temperaturePoints, temperatureOpacity } = temperature.uniforms;

        temperature.set(temperatures, 1.5);
        expect(temperaturePoints.value[1]!.toArray()).toEqual([3000, -1]);
        expect(temperatureOpacity.value).toBeGreaterThan(0);

        temperature.set(undefined, 1);
        expect(temperatureOpacity.value).toBe(0);
    });
});
