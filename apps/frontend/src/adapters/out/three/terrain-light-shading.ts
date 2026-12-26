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

/** Where a material gets the baked light from: its own per-vertex attribute (the terrain) or the shared map (the rest). */
export type TerrainLightSource = 'attribute' | 'map';

/** How much of the baked light is used: share of the sun taken by cast shadows, of the sky by occlusion (0–1). */
export interface TerrainLightStrength {
    shadow: number;
    occlusion: number;
}

/**
 * The baked terrain light (ADR-0040) as shader uniforms shared by all lit materials: a two-channel map over the
 * terrain bounds (sun, sky) for the objects on the terrain, and the strengths. Until a light is set, the map is white:
 * everything is lit evenly, as without baked light.
 */
export class TerrainLightUniforms {
    readonly uniforms = {
        terrainLightMap: { value: whiteMap() },
        /** min x, min z, 1 / width, 1 / depth of the terrain bounds: world x/z → map uv. */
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
        this.setMap(map, new Vector4(min.x, min.z, 1 / (max.x - min.x), 1 / (max.z - min.z)));
    }

    /** Adds the baked light to a Lambert material's shader (in `onBeforeCompile`). */
    apply(shader: WebGLProgramParametersWithUniforms, source: TerrainLightSource): void {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = withTerrainLightVertex(shader.vertexShader, source);
        shader.fragmentShader = withTerrainLightFragment(shader.fragmentShader);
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
 * Passes the light (sun, sky; 0–1) to the fragment shader: from the `terrainLight` attribute, or looked up in the map
 * at the vertex's world position (objects standing on the terrain take the light of the ground below them).
 */
export function withTerrainLightVertex(vertexShader: string, source: TerrainLightSource): string {
    if (!vertexShader.includes(VERTEX_CHUNK)) throw new Error('Unsupported three.js shader: project_vertex missing');
    const declarations =
        source === 'attribute'
            ? 'attribute vec2 terrainLight;\nvarying vec2 vTerrainLight;'
            : 'uniform sampler2D terrainLightMap;\nuniform vec4 terrainLightBounds;\nvarying vec2 vTerrainLight;';
    const value =
        source === 'attribute'
            ? 'vTerrainLight = terrainLight;'
            : `{
        vec4 lightPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
            lightPosition = instanceMatrix * lightPosition;
        #endif
        vec2 ground = ( ( modelMatrix * lightPosition ).xz - terrainLightBounds.xy ) * terrainLightBounds.zw;
        vTerrainLight = terrainLightBounds.z > 0.0 ? texture2D( terrainLightMap, clamp( ground, 0.0, 1.0 ) ).rg : vec2( 1.0 );
    }`;
    return vertexShader.replace('void main() {', `${declarations}\nvoid main() {`).replace(VERTEX_CHUNK, `${VERTEX_CHUNK}\n    ${value}`);
}

/** Dims the direct (sun) light by the shadow and the indirect (sky) light by the occlusion, each by its strength. */
export function withTerrainLightFragment(fragmentShader: string): string {
    if (!fragmentShader.includes(FRAGMENT_CHUNK)) throw new Error('Unsupported three.js shader: lights_fragment_end missing');
    return fragmentShader
        .replace('void main() {', 'uniform vec2 terrainLightStrength;\nvarying vec2 vTerrainLight;\nvoid main() {')
        .replace(
            FRAGMENT_CHUNK,
            `${FRAGMENT_CHUNK}
    reflectedLight.directDiffuse *= 1.0 - terrainLightStrength.x * ( 1.0 - vTerrainLight.x );
    reflectedLight.indirectDiffuse *= 1.0 - terrainLightStrength.y * ( 1.0 - vTerrainLight.y );`
        );
}

function whiteMap(): DataTexture {
    const map = new DataTexture(new Uint8Array([255, 255]), 1, 1, RGFormat, UnsignedByteType);
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    return map;
}
