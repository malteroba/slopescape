import { Color, type MeshLambertMaterial, Vector2 } from 'three';
import type { SnowCover } from '@/domain/geometry/solid-mesh';

const CHUNK = '#include <normal_fragment_begin>';

/**
 * Inserts snow after three's `normal_fragment_begin` chunk: the more a face points up (its flat-shading normal against
 * the world's up axis), the more of its colour is replaced by the snow colour, before the lighting.
 */
export function withSnowShading(fragmentShader: string): string {
    if (!fragmentShader.includes(CHUNK)) throw new Error('Unsupported three.js shader: normal_fragment_begin missing');
    return fragmentShader
        .replace('void main() {', 'uniform vec3 snowColor;\nuniform float snowAmount;\nuniform vec2 snowSlopeCosines;\nvoid main() {')
        .replace(
            CHUNK,
            `${CHUNK}
    {
        // normal and the world's up axis in view space
        vec3 up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
        float flatness = smoothstep( snowSlopeCosines.x, snowSlopeCosines.y, dot( normal, up ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, snowColor, snowAmount * flatness );
    }`
        );
}

/** Cosines of the slopes where the snow starts (`noneAboveDegrees`) and covers fully (`fullBelowDegrees`). */
export function snowSlopeCosines(snow: SnowCover): [number, number] {
    const cos = (degrees: number): number => Math.cos((degrees * Math.PI) / 180);
    return [cos(snow.noneAboveDegrees), cos(snow.fullBelowDegrees)];
}

/** Makes a flat-shaded Lambert material show `snow` on its upward faces. */
export function applySnowShading(material: MeshLambertMaterial, snow: SnowCover): void {
    const [r, g, b] = snow.color;
    const uniforms = {
        snowColor: { value: new Color().setRGB(r, g, b, 'srgb') },
        snowAmount: { value: snow.amount },
        snowSlopeCosines: { value: new Vector2(...snowSlopeCosines(snow)) },
    };
    material.onBeforeCompile = (shader): void => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = withSnowShading(shader.fragmentShader);
    };
    // one program for all snowy materials; the uniforms differ per material
    material.customProgramCacheKey = (): string => 'snow';
}
