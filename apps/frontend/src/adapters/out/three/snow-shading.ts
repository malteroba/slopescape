import { Color, type MeshLambertMaterial, Vector2 } from 'three';
import type { SnowCover } from '@/domain/geometry/solid-mesh';

const CHUNK = '#include <normal_fragment_begin>';

/** Uniforms of the snow, and how much of the colour it replaces on a face with this normal (in view space). */
export const SNOW_FUNCTION = `uniform vec3 snowColor;
uniform float snowAmount;
uniform vec2 snowSlopeCosines;

float snowShare( const in vec3 faceNormal ) {
    // the world's up axis in view space
    vec3 up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    return snowAmount * smoothstep( snowSlopeCosines.x, snowSlopeCosines.y, dot( faceNormal, up ) );
}
`;

/**
 * Inserts snow after three's `normal_fragment_begin` chunk: the more a face points up (its flat-shading normal against
 * the world's up axis), the more of its colour is replaced by the snow colour, before the lighting.
 */
export function withSnowShading(fragmentShader: string): string {
    if (!fragmentShader.includes(CHUNK)) throw new Error('Unsupported three.js shader: normal_fragment_begin missing');
    return fragmentShader
        .replace('void main() {', `${SNOW_FUNCTION}\nvoid main() {`)
        .replace(CHUNK, `${CHUNK}\n    diffuseColor.rgb = mix( diffuseColor.rgb, snowColor, snowShare( normal ) );`);
}

/** Cosines of the slopes where the snow starts (`noneAboveDegrees`) and covers fully (`fullBelowDegrees`). */
export function snowSlopeCosines(snow: SnowCover): [number, number] {
    const cos = (degrees: number): number => Math.cos((degrees * Math.PI) / 180);
    return [cos(snow.noneAboveDegrees), cos(snow.fullBelowDegrees)];
}

/** The uniforms of `SNOW_FUNCTION`. */
export function snowUniforms(snow: SnowCover): {
    snowColor: { value: Color };
    snowAmount: { value: number };
    snowSlopeCosines: { value: Vector2 };
} {
    const [r, g, b] = snow.color;
    return {
        snowColor: { value: new Color().setRGB(r, g, b, 'srgb') },
        snowAmount: { value: snow.amount },
        snowSlopeCosines: { value: new Vector2(...snowSlopeCosines(snow)) },
    };
}

/** Makes a flat-shaded Lambert material show `snow` on its upward faces. */
export function applySnowShading(material: MeshLambertMaterial, snow: SnowCover): void {
    const uniforms = snowUniforms(snow);
    material.onBeforeCompile = (shader): void => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = withSnowShading(shader.fragmentShader);
    };
    // one program for all snowy materials; the uniforms differ per material
    material.customProgramCacheKey = (): string => 'snow';
}
