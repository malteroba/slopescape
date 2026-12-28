import { Color, type WebGLProgramParametersWithUniforms } from 'three';
import type { SnowCover } from '@/domain/geometry/solid-mesh';
import { LAND_COVER_DRAWN_KINDS, type LandCoverDrawnKind } from '@/domain/map-data/land-cover';
import type { HexColor } from '@/domain/shared/color';
import { SNOW_FUNCTION, snowUniforms } from './snow-shading';

const MAP = '#include <map_fragment>';
const COLOR = '#include <color_fragment>';
const NORMAL = '#include <normal_fragment_begin>';
const NO_SNOW: SnowCover = { amount: 0, color: [1, 1, 1], fullBelowDegrees: 25, noneAboveDegrees: 50 };

/** The colours of the land cover (ADR-0050), in the order of the channels of its image, and the snow on its forests as shader uniforms. */
export class LandCoverUniforms {
    private readonly uniforms = {
        landCoverColors: { value: LAND_COVER_DRAWN_KINDS.map(() => new Color()) },
        ...snowUniforms(NO_SNOW),
    };

    set(colors: Readonly<Record<LandCoverDrawnKind, HexColor>>, forestSnow: SnowCover): void {
        LAND_COVER_DRAWN_KINDS.forEach((kind, i) => this.uniforms.landCoverColors.value[i]!.set(colors[kind]));
        const { snowColor, snowAmount, snowSlopeCosines } = snowUniforms(forestSnow);
        this.uniforms.snowColor.value = snowColor.value;
        this.uniforms.snowAmount.value = snowAmount.value;
        this.uniforms.snowSlopeCosines.value = snowSlopeCosines.value;
    }

    /** Adds the land cover to a Lambert material's shader (in `onBeforeCompile`). */
    apply(shader: WebGLProgramParametersWithUniforms): void {
        Object.assign(shader.uniforms, this.uniforms);
        shader.fragmentShader = withLandCover(shader.fragmentShader);
    }
}

/**
 * With `LAND_COVER` defined, the map holds the shares of the kinds (`LandCoverRasterizer`) instead of a picture and is laid
 * over the vertex colours, the ground. Close up, the texture is stretched and the shares change slowly from one texel to
 * the next: every pixel then takes the kind (or the ground) with the largest share, so the edge is a line, smoothed over
 * one pixel of the screen. From afar, where a pixel holds several texels, the shares mix the colours as they are.
 * Forests get the snow of the canopy (`withSnowShading`), by the slope of the face, so that both look the same.
 */
export function withLandCover(fragmentShader: string): string {
    if (!fragmentShader.includes(MAP) || !fragmentShader.includes(COLOR) || !fragmentShader.includes(NORMAL)) {
        throw new Error('Unsupported three.js shader: map_fragment, color_fragment or normal_fragment_begin missing');
    }
    return fragmentShader
        .replace(
            'void main() {',
            `#ifdef LAND_COVER
uniform vec3 landCoverColors[ 3 ];
${SNOW_FUNCTION}
/** How much of the pixel is forest. */
float forestShare = 0.0;

/** The shares of the kinds and, last, of the ground. */
vec4 landCoverShares( const in vec2 uv ) {
    vec3 kinds = texture2D( map, uv ).rgb;
    return vec4( kinds, max( 0.0, 1.0 - kinds.r - kinds.g - kinds.b ) );
}

vec3 withLandCover( const in vec3 ground ) {
    vec4 shares = landCoverShares( vMapUv );
    // the mean of four places half a texel apart changes evenly across an edge, which a single one does not: the edge
    // would be wavy
    vec2 halfTexel = 0.5 / vec2( textureSize( map, 0 ) );
    vec4 even = 0.25 * (
        landCoverShares( vMapUv + halfTexel ) + landCoverShares( vMapUv - halfTexel ) +
        landCoverShares( vMapUv + vec2( halfTexel.x, - halfTexel.y ) ) + landCoverShares( vMapUv + vec2( - halfTexel.x, halfTexel.y ) )
    );
    // how far each share is ahead of the largest other one: 0 on the edge
    vec4 lead = even - max( max( even.yxxx, even.zzyy ), even.wwwz );
    vec4 perPixel = sqrt( dFdx( lead ) * dFdx( lead ) + dFdy( lead ) * dFdy( lead ) );
    vec4 sharp = clamp( lead / max( perPixel, 1e-4 ) + 0.5, 0.0, 1.0 );
    sharp /= sharp.x + sharp.y + sharp.z + sharp.w;
    // on a slope seen at a flat angle one direction can be stretched and the other not
    vec2 texels = vMapUv * vec2( textureSize( map, 0 ) );
    float texelsPerPixel = min( length( dFdx( texels ) ), length( dFdy( texels ) ) );
    vec4 weights = mix( sharp, shares, smoothstep( 0.5, 1.0, texelsPerPixel ) );
    forestShare = weights.y;
    return landCoverColors[ 0 ] * weights.x + landCoverColors[ 1 ] * weights.y + landCoverColors[ 2 ] * weights.z + ground * weights.w;
}
#endif

void main() {`
        )
        .replace(
            MAP,
            `#ifdef LAND_COVER
    diffuseColor.rgb *= withLandCover( vColor.rgb );
#else
    ${MAP}
#endif`
        )
        .replace(
            COLOR,
            `#ifndef LAND_COVER
    ${COLOR}
#endif`
        )
        .replace(
            NORMAL,
            `${NORMAL}
#ifdef LAND_COVER
    diffuseColor.rgb += forestShare * snowShare( normal ) * ( snowColor - landCoverColors[ 1 ] );
#endif`
        );
}
