const MAP = '#include <map_fragment>';
const COLOR = '#include <color_fragment>';

/**
 * With `GROUND_UNDER_MAP` defined, the map (premultiplied alpha) is laid over the vertex colours instead of being
 * multiplied with them: the transparent land cover over the facet colours of the ground.
 */
export function withGroundUnderMap(fragmentShader: string): string {
    if (!fragmentShader.includes(MAP) || !fragmentShader.includes(COLOR)) {
        throw new Error('Unsupported three.js shader: map_fragment or color_fragment missing');
    }
    return fragmentShader
        .replace(
            MAP,
            `#ifdef GROUND_UNDER_MAP
    {
        vec4 cover = texture2D( map, vMapUv );
        diffuseColor.rgb *= vColor.rgb * ( 1.0 - cover.a ) + cover.rgb;
    }
#else
    ${MAP}
#endif`
        )
        .replace(
            COLOR,
            `#ifndef GROUND_UNDER_MAP
    ${COLOR}
#endif`
        );
}
