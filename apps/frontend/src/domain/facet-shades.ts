import { finishHash } from './hash';

/**
 * Brightness factor per triangle of a mesh, 1 ± `jitter` (uniformly spread), so neighbouring facets of the low-poly
 * surface differ slightly even where they have the same colour. Deterministic: hashed from the triangle's vertex
 * indices, so the same mesh always gets the same shades.
 */
export function facetShades(indices: Uint32Array, jitter: number): Float32Array {
    const shades = new Float32Array(Math.floor(indices.length / 3));
    for (let t = 0; t < shades.length; t++) {
        let state = 0x811c9dc5;
        for (let k = 0; k < 3; k++) state = Math.imul(state ^ indices[3 * t + k]!, 0x01000193);
        shades[t] = 1 + jitter * (2 * finishHash(state) - 1);
    }
    return shades;
}
