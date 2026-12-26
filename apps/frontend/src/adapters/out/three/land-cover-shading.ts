import { Color, type WebGLProgramParametersWithUniforms } from 'three';
import { LAND_COVER_DRAWN_KINDS, type LandCoverDrawnKind } from '@/domain/map-data/land-cover';
import type { HexColor } from '@/domain/shared/color';

const MAP = '#include <map_fragment>';
const COLOR = '#include <color_fragment>';

/** The colours of the land cover (ADR-0050) as shader uniforms, in the order of the channels of its image. */
export class LandCoverUniforms {
    private readonly uniforms = { landCoverColors: { value: LAND_COVER_DRAWN_KINDS.map(() => new Color()) } };

    set(colors: Readonly<Record<LandCoverDrawnKind, HexColor>>): void {
        LAND_COVER_DRAWN_KINDS.forEach((kind, i) => this.uniforms.landCoverColors.value[i]!.set(colors[kind]));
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
 */
export function withLandCover(fragmentShader: string): string {
    if (!fragmentShader.includes(MAP) || !fragmentShader.includes(COLOR)) {
        throw new Error('Unsupported three.js shader: map_fragment or color_fragment missing');
    }
    return fragmentShader
        .replace(
            'void main() {',
            `#ifdef LAND_COVER
uniform vec3 landCoverColors[ 3 ];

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
        );
}
