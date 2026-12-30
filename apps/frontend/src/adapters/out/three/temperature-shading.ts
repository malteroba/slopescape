import {
    DataTexture,
    LinearFilter,
    type MeshLambertMaterial,
    SRGBColorSpace,
    Vector2,
    type WebGLProgramParametersWithUniforms,
} from 'three';
import type { AirTemperature } from '@/domain/ski-areas/weather';
import { MAX_CELSIUS, MIN_CELSIUS, TEMPERATURE_STEP, temperatureColor } from '@/domain/style/temperature';

const VERTEX_CHUNK = '#include <project_vertex>';
const COLOR_CHUNK = '#include <lights_lambert_fragment>';
const OUTPUT_CHUNK = '#include <opaque_fragment>';
/** Heights with a temperature in the shader; the forecast has six at most. */
const MAX_POINTS = 8;
/** The rest of the land cover shows through. */
const OPACITY = 0.88;
const TEXELS_PER_STEP = 16;

/**
 * The air temperature as colours by height with a line at 0 °C (FR-TEX-008), over the colours of the terrain and the
 * solids on it. Shared by their materials: another day only changes uniforms.
 */
export class TemperatureUniforms {
    readonly uniforms = {
        temperatureOpacity: { value: 0 },
        /** World height and temperature, ascending. */
        temperaturePoints: { value: Array.from({ length: MAX_POINTS }, (_, i) => new Vector2(i, 0)) },
        temperatureScale: { value: scaleTexture() },
    };

    set(temperatures: readonly AirTemperature[] | undefined, verticalExaggeration: number): void {
        this.uniforms.temperatureOpacity.value = temperatures ? OPACITY : 0;
        if (!temperatures) return;
        shaderPoints(temperatures).forEach(({ elevationM, celsius }, i) =>
            this.uniforms.temperaturePoints.value[i]!.set(elevationM * verticalExaggeration, celsius)
        );
    }

    /** Adds the temperatures to a Lambert material's shader (in `onBeforeCompile`), after all that changes its colour. */
    apply(shader: WebGLProgramParametersWithUniforms): void {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = withTemperatureHeight(shader.vertexShader);
        shader.fragmentShader = withTemperatureColors(shader.fragmentShader);
    }

    /** Colours a material on the terrain like the ground at its height. */
    applyTo(material: MeshLambertMaterial): MeshLambertMaterial {
        const ownShading = material.onBeforeCompile.bind(material);
        const ownKey = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer): void => {
            ownShading(shader, renderer);
            this.apply(shader);
        };
        material.customProgramCacheKey = (): string => `temperature ${ownKey}`;
        return material;
    }
}

/** As many points as the shader has: the line through the last two goes on. */
export function shaderPoints(temperatures: readonly AirTemperature[]): AirTemperature[] {
    const points = temperatures.slice(0, MAX_POINTS);
    while (points.length < MAX_POINTS) {
        const [a, b] = [points.at(-2)!, points.at(-1)!];
        points.push({ elevationM: 2 * b.elevationM - a.elevationM, celsius: 2 * b.celsius - a.celsius });
    }
    return points;
}

export function withTemperatureHeight(vertexShader: string): string {
    if (!vertexShader.includes(VERTEX_CHUNK)) throw new Error('Unsupported three.js shader: project_vertex missing');
    return vertexShader
        .replace('void main() {', 'varying float vTemperatureHeight;\nvoid main() {')
        .replace(VERTEX_CHUNK, `${VERTEX_CHUNK}\n    vTemperatureHeight = ( modelMatrix * vec4( transformed, 1.0 ) ).y;`);
}

export function withTemperatureColors(fragmentShader: string): string {
    if (!fragmentShader.includes(COLOR_CHUNK) || !fragmentShader.includes(OUTPUT_CHUNK)) {
        throw new Error('Unsupported three.js shader: lights_lambert_fragment or opaque_fragment missing');
    }
    return fragmentShader
        .replace(
            'void main() {',
            `uniform float temperatureOpacity;
uniform vec2 temperaturePoints[ ${MAX_POINTS} ];
uniform sampler2D temperatureScale;
varying float vTemperatureHeight;

float temperatureAt( const in float height ) {
    vec2 a = temperaturePoints[ 0 ];
    vec2 b = temperaturePoints[ 1 ];
    for ( int i = 1; i < ${MAX_POINTS - 1}; i ++ ) {
        if ( height > temperaturePoints[ i ].x ) {
            a = temperaturePoints[ i ];
            b = temperaturePoints[ i + 1 ];
        }
    }
    return mix( a.y, b.y, ( height - a.x ) / ( b.x - a.x ) );
}

void main() {`
        )
        .replace(
            COLOR_CHUNK,
            `float celsius = temperatureAt( vTemperatureHeight );
    float onScale = ( celsius - ${MIN_CELSIUS.toFixed(1)} ) / ${(MAX_CELSIUS - MIN_CELSIUS).toFixed(1)};
    diffuseColor.rgb = mix( diffuseColor.rgb, texture2D( temperatureScale, vec2( onScale, 0.5 ) ).rgb, temperatureOpacity );
    ${COLOR_CHUNK}`
        )
        .replace(
            OUTPUT_CHUNK,
            `if ( temperatureOpacity > 0.0 ) {
        // as wide on the screen near and far, with a white edge
        float pixels = abs( celsius ) / max( fwidth( celsius ), 1e-6 );
        outgoingLight = mix( outgoingLight, vec3( 1.0 ), 0.9 * ( 1.0 - smoothstep( 2.2, 3.4, pixels ) ) );
        outgoingLight = mix( outgoingLight, vec3( 0.434, 0.010, 0.114 ), 1.0 - smoothstep( 0.5, 1.5, pixels ) );
    }
    ${OUTPUT_CHUNK}`
        );
}

/** The scale from the coldest to the warmest step; its texels blend, so the edge of a step is smooth close up. */
function scaleTexture(): DataTexture {
    const width = ((MAX_CELSIUS - MIN_CELSIUS) / TEMPERATURE_STEP) * TEXELS_PER_STEP;
    const texels = Array.from({ length: width }, (_, i) =>
        temperatureColor(MIN_CELSIUS + ((i + 0.5) * TEMPERATURE_STEP) / TEXELS_PER_STEP).map((channel) => Math.round(channel * 255))
    );
    const texture = new DataTexture(Uint8Array.from(texels.flatMap((rgb) => [...rgb, 255])), width, 1);
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}
