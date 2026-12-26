import type { WebGLProgramParametersWithUniforms } from 'three';

const VERTEX_CHUNK = '#include <project_vertex>';
const FRAGMENT_CHUNK = '#include <normal_fragment_maps>';

/** Shades gentle ground calmly (ADR-0052): its facets take part of the normal of the slope they lie in (`calmNormals`). */
export function applyCalmShading(shader: WebGLProgramParametersWithUniforms, share: number): void {
    shader.uniforms.calmShare = { value: share };
    shader.vertexShader = withCalmNormals(shader.vertexShader);
    shader.fragmentShader = withCalmShading(shader.fragmentShader);
}

/** Passes the `calmNormal` attribute on; ground without it (portals, banks) has (0, 0, 0) and keeps its own normals. */
export function withCalmNormals(vertexShader: string): string {
    if (!vertexShader.includes(VERTEX_CHUNK)) throw new Error('Unsupported three.js shader: project_vertex missing');
    return vertexShader
        .replace('void main() {', 'attribute vec3 calmNormal;\nvarying vec3 vCalmNormal;\nvoid main() {')
        .replace(VERTEX_CHUNK, `${VERTEX_CHUNK}\n    vCalmNormal = normalMatrix * calmNormal;`);
}

/** Turns the normal, after the crease shading, towards the calm one, whose length says how much. */
export function withCalmShading(fragmentShader: string): string {
    if (!fragmentShader.includes(FRAGMENT_CHUNK)) throw new Error('Unsupported three.js shader: normal_fragment_maps missing');
    return fragmentShader.replace('void main() {', 'uniform float calmShare;\nvarying vec3 vCalmNormal;\nvoid main() {').replace(
        FRAGMENT_CHUNK,
        `{
        float calm = min( length( vCalmNormal ), 1.0 );
        if ( calm > 0.0 ) normal = normalize( mix( normal, vCalmNormal / calm, calmShare * calm ) );
    }
    ${FRAGMENT_CHUNK}`
    );
}
