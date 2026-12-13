import type { MeshLambertMaterial } from 'three';

/** Width of the blend from the smooth to the face normal, in degrees of deviation. */
const BLEND_DEGREES = 5;
const CHUNK = '#include <normal_fragment_begin>';

/**
 * Inserts crease shading after three's `normal_fragment_begin` chunk: where the interpolated vertex normal deviates
 * from the face normal by about half the crease angle or more, i.e. on faces next to an edge whose two faces meet at
 * `creaseAngle` or more (ridges, crests), the face normal is used, so the edge stays sharp; elsewhere the smooth
 * normal. Needs no duplicated vertices, unlike creased vertex normals.
 */
export function withCreaseShading(fragmentShader: string): string {
    if (!fragmentShader.includes(CHUNK)) throw new Error('Unsupported three.js shader: normal_fragment_begin missing');
    return fragmentShader.replace('void main() {', 'uniform vec2 creaseCosines;\nvoid main() {').replace(
        CHUNK,
        `${CHUNK}
    {
        // the same face normal as three's flat shading
        vec3 faceNormal = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
        float crease = 1.0 - smoothstep( creaseCosines.x, creaseCosines.y, dot( faceNormal, normal ) );
        normal = normalize( mix( normal, faceNormal, crease ) );
    }`
    );
}

/**
 * Cosines of the deviation at which the face normal is fully used (half the crease angle) and from which the blend
 * starts; 0° gives flat shading everywhere, 180° smooth shading everywhere.
 */
export function creaseCosines(creaseAngleDegrees: number): [number, number] {
    const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
    const half = creaseAngleDegrees / 2;
    const start = Math.cos(toRad(Math.max(half - BLEND_DEGREES, 0)));
    // GLSL's smoothstep needs edge0 < edge1, also for a crease angle of 0°
    return [Math.min(Math.cos(toRad(half)), start - 1e-6), start];
}

/** Makes `material` shade edges of at least `creaseAngleDegrees` sharp (see `withCreaseShading`). */
export function applyCreaseShading(material: MeshLambertMaterial, creaseAngleDegrees: number): void {
    const cosines = creaseCosines(creaseAngleDegrees);
    material.onBeforeCompile = (shader): void => {
        shader.uniforms.creaseCosines = { value: cosines };
        shader.fragmentShader = withCreaseShading(shader.fragmentShader);
    };
    // separate program from the plain Lambert materials of the layers
    material.customProgramCacheKey = (): string => `crease-${creaseAngleDegrees}`;
}
