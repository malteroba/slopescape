import type { WebGLProgramParametersWithUniforms } from 'three';

const VERTEX_CHUNK = '#include <color_vertex>';
/** Follows `map_fragment` and `color_fragment` in three's Lambert shader, also with `withGroundUnderMap`. */
const FRAGMENT_CHUNK = '#include <alphamap_fragment>';

/** Multiplies the diffuse colour (vertex colours and map) by the `facetShade` attribute, one value per facet. */
export function withFacetShade(shader: WebGLProgramParametersWithUniforms): void {
    if (!shader.vertexShader.includes(VERTEX_CHUNK) || !shader.fragmentShader.includes(FRAGMENT_CHUNK)) {
        throw new Error('Unsupported three.js shader: color_vertex or alphamap_fragment missing');
    }
    shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute float facetShade;\nvarying float vFacetShade;\nvoid main() {')
        .replace(VERTEX_CHUNK, `${VERTEX_CHUNK}\n    vFacetShade = facetShade;`);
    shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'varying float vFacetShade;\nvoid main() {')
        .replace(FRAGMENT_CHUNK, `diffuseColor.rgb *= vFacetShade;\n    ${FRAGMENT_CHUNK}`);
}
