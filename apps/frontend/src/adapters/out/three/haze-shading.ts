import { Fog, ShaderChunk } from 'three';
import type { Haze } from '@/domain/view/haze';

/**
 * Three's linear fog drawn as haze (FR-TERRAIN-013): it thickens exponentially from its start (`near`) with the reach
 * (`far`). Three offers either a start or the exponential curve; replacing its shader chunk reaches all materials,
 * those of the lines too.
 */
const HAZE_CHUNK = `#ifdef USE_FOG
    float haze = 1.0 - exp( - max( vFogDepth - fogNear, 0.0 ) / fogFar );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, haze );
#endif`;

/** The haze of a scene, for `Scene.fog`. */
export function createHaze(color: number, haze: Haze): Fog {
    ShaderChunk.fog_fragment = HAZE_CHUNK;
    return new Fog(color, haze.startM, haze.reachM);
}

export function updateHaze(fog: Fog, { startM, reachM }: Haze): void {
    fog.near = startM;
    fog.far = reachM;
}
