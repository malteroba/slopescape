import {
    DataTexture,
    LinearFilter,
    type MeshLambertMaterial,
    RGFormat,
    UnsignedByteType,
    Vector2,
    Vector4,
    type WebGLProgramParametersWithUniforms,
} from 'three';
import type { TerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

const VERTEX_CHUNK = '#include <project_vertex>';
const FRAGMENT_CHUNK = '#include <lights_fragment_end>';

/** Where a material gets the sky light from: its own per-vertex attribute (the terrain) or the shared map (the rest). */
export type TerrainLightSource = 'attribute' | 'map';

/** How much of the baked light is used: share of the sun taken by cast shadows, of the sky by occlusion (0–1). */
export interface TerrainLightStrength {
    shadow: number;
    occlusion: number;
}

/**
 * The baked terrain light (ADR-0040) as shader uniforms shared by all lit materials: a two-channel map over the
 * terrain bounds (sun, sky; `TerrainLight.values`) and the strengths. Until a light is set, the map is white:
 * everything is lit evenly, as without baked light.
 */
export class TerrainLightUniforms {
    readonly uniforms = {
        terrainLightMap: { value: whiteMap() },
        /** Offset and scale: world x/z → map uv. */
        terrainLightBounds: { value: new Vector4(0, 0, 0, 0) },
        terrainLightStrength: { value: new Vector2() },
    };

    constructor(strength: TerrainLightStrength) {
        this.uniforms.terrainLightStrength.value.set(strength.shadow, strength.occlusion);
    }

    /** Lights the terrain's surroundings evenly again (a new terrain, or none). */
    reset(): void {
        this.setMap(whiteMap(), new Vector4(0, 0, 0, 0));
    }

    set(light: TerrainLight, model: TerrainModel): void {
        const map = new DataTexture(light.values, light.width, light.height, RGFormat, UnsignedByteType);
        map.magFilter = LinearFilter;
        map.minFilter = LinearFilter;
        // rows of two bytes per cell are not 4-byte aligned for odd widths
        map.unpackAlignment = 1;
        map.needsUpdate = true;
        const { min, max } = model.bounds;
        // the outermost cells lie on the bounds, their texels half a texel inside the map
        const scaleX = (light.width - 1) / light.width / (max.x - min.x);
        const scaleZ = (light.height - 1) / light.height / (max.z - min.z);
        this.setMap(map, new Vector4(0.5 / light.width - min.x * scaleX, 0.5 / light.height - min.z * scaleZ, scaleX, scaleZ));
    }

    /** Adds the baked light to a Lambert material's shader (in `onBeforeCompile`). */
    apply(shader: WebGLProgramParametersWithUniforms, source: TerrainLightSource): void {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = withTerrainLightVertex(shader.vertexShader, source);
        shader.fragmentShader = withTerrainLightFragment(shader.fragmentShader, source);
    }

    /** Lights a material on the terrain with the baked light of the ground below it, on top of its own shading. */
    applyTo(material: MeshLambertMaterial): MeshLambertMaterial {
        const ownShading = material.onBeforeCompile.bind(material);
        const ownKey = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer): void => {
            ownShading(shader, renderer);
            this.apply(shader, 'map');
        };
        material.customProgramCacheKey = (): string => `terrain-light-map ${ownKey}`;
        return material;
    }

    dispose(): void {
        this.uniforms.terrainLightMap.value.dispose();
    }

    private setMap(map: DataTexture, bounds: Vector4): void {
        this.uniforms.terrainLightMap.value.dispose();
        this.uniforms.terrainLightMap.value = map;
        this.uniforms.terrainLightBounds.value.copy(bounds);
    }
}

/**
 * Passes the place in the light map to the fragment shader (objects take the light of the ground below them), and the
 * sky (0–1) of the terrain, which is one per facet, from its `terrainSky` attribute.
 */
export function withTerrainLightVertex(vertexShader: string, source: TerrainLightSource): string {
    if (!vertexShader.includes(VERTEX_CHUNK)) throw new Error('Unsupported three.js shader: project_vertex missing');
    const ownSky = source === 'attribute';
    const declarations = `uniform vec4 terrainLightBounds;
varying vec2 vTerrainLightUv;
${ownSky ? 'attribute float terrainSky;\nvarying float vTerrainSky;' : ''}`;
    const value = `{
        vec4 lightPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
            lightPosition = instanceMatrix * lightPosition;
        #endif
        vTerrainLightUv = terrainLightBounds.xy + ( modelMatrix * lightPosition ).xz * terrainLightBounds.zw;
        ${ownSky ? 'vTerrainSky = terrainSky;' : ''}
    }`;
    return vertexShader.replace('void main() {', `${declarations}\nvoid main() {`).replace(VERTEX_CHUNK, `${VERTEX_CHUNK}\n    ${value}`);
}

/**
 * Dims the direct (sun) light by the shadow and the indirect (sky) light by the occlusion, each by its strength. The
 * edge of the shadow is found per pixel, where the margin in the map passes 0.5, and is one pixel wide at any zoom.
 */
export function withTerrainLightFragment(fragmentShader: string, source: TerrainLightSource): string {
    if (!fragmentShader.includes(FRAGMENT_CHUNK)) throw new Error('Unsupported three.js shader: lights_fragment_end missing');
    const ownSky = source === 'attribute';
    const declarations = `uniform sampler2D terrainLightMap;
uniform vec2 terrainLightStrength;
varying vec2 vTerrainLightUv;
${ownSky ? 'varying float vTerrainSky;' : ''}`;
    return fragmentShader.replace('void main() {', `${declarations}\nvoid main() {`).replace(
        FRAGMENT_CHUNK,
        `${FRAGMENT_CHUNK}
    vec2 terrainLight = texture2D( terrainLightMap, vTerrainLightUv ).rg;
    float sunMargin = terrainLight.x - 0.5;
    float sunLight = clamp( 0.5 + sunMargin / max( fwidth( sunMargin ), 0.0001 ), 0.0, 1.0 );
    reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x * ( 1.0 - sunLight );
    reflectedLight.indirectDiffuse *= 1.0 - terrainLightStrength.y * ( 1.0 - ${ownSky ? 'vTerrainSky' : 'terrainLight.y'} );`
    );
}

function whiteMap(): DataTexture {
    const map = new DataTexture(new Uint8Array([255, 255]), 1, 1, RGFormat, UnsignedByteType);
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    return map;
}
