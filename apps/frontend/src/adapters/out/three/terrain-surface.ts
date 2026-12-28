import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, NoColorSpace, SRGBColorSpace, type Scene, Texture } from 'three';
import type { SurfaceAppearance } from '@/application/ports/scene-renderer';
import { type TerrainLight, facetLight, vertexLight } from '@/domain/terrain/terrain-light';
import { type TerrainModel, terrainElementAt } from '@/domain/terrain/terrain-model';
import { applyCalmShading } from './calm-shading';
import { applyCreaseShading } from './crease-shading';
import { LandCoverUniforms } from './land-cover-shading';
import type { TerrainLightUniforms } from './terrain-light-shading';
import { toLinear } from './vertex-colors';

/** Light grey with a slight blue tint, to go with the snow. */
const BASE_COLOR = 0xaab6c4;

export interface TerrainShading {
    /** Edges of the full grid whose faces meet at this angle or more are shaded sharp (ridges). */
    creaseAngleDegrees: number;
    /** How much gentle ground of the low-poly surface is shaded like the slope it lies in (0–1, ADR-0052). */
    calmShare: number;
}

/** The terrain in the scene: its surface with colours, texture and baked light, ground added by the layers, and the block below it. */
export class TerrainSurface {
    private meshes: Mesh<BufferGeometry, MeshLambertMaterial>[] = [];
    private shown: TerrainModel | undefined;
    /** Triangle corners of the terrain surface when its vertices are not shared (low-poly: colours per facet). */
    private corners: Uint32Array | undefined;
    private texture: Texture<ImageBitmap> | undefined;
    private readonly landCover = new LandCoverUniforms();
    /** Ground added by the layers, by layer. */
    private readonly addedGround = new Map<string, Mesh<BufferGeometry, MeshLambertMaterial>>();

    constructor(
        private readonly scene: Scene,
        private readonly light: TerrainLightUniforms,
        private readonly shading: TerrainShading,
        private readonly maxAnisotropy: () => number,
        private readonly render: () => void
    ) {}

    get model(): TerrainModel | undefined {
        return this.shown;
    }

    /** Replaces the terrain shown; not rendered yet. */
    show(model: TerrainModel): void {
        this.dispose();
        // the low-poly surface gets three vertices of its own per triangle, so it can be coloured facet by facet
        this.corners = model.surface === 'simplified' ? model.indices : undefined;
        const surface = new BufferGeometry();
        surface.setAttribute('position', new BufferAttribute(this.byCorner(model.positions, 3), 3));
        surface.setAttribute('color', new BufferAttribute(this.byCorner(model.colors, 3), 3));
        surface.setAttribute('uv', new BufferAttribute(this.byCorner(model.uvs, 2), 2));
        if (!this.corners) surface.setIndex(new BufferAttribute(model.indices, 1));
        surface.computeVertexNormals();
        // lit evenly until the baked light arrives (`setTerrainLight`); one byte per channel
        const corners = surface.getAttribute('position').count;
        surface.setAttribute('terrainLight', new BufferAttribute(new Uint8Array(corners * 2).fill(255), 2, true));

        const { calmNormals } = model;
        if (calmNormals)
            surface.setAttribute('calmNormal', new BufferAttribute(calmNormalsByCorner(calmNormals, model.verticalExaggeration), 3, true));

        const base = new BufferGeometry();
        base.setAttribute('position', new BufferAttribute(model.base.positions, 3));
        base.setIndex(new BufferAttribute(model.base.indices, 1));

        // pushed back in the depth buffer so that the pistes and lifts on the surface stay visible
        const material = new MeshLambertMaterial({
            vertexColors: true,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
        });
        // the low-poly mesh shows its facets (ADR-0023); the full grid keeps smooth slopes with sharp crests
        applyCreaseShading(material, model.surface === 'simplified' ? 0 : this.shading.creaseAngleDegrees);
        const crease = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer): void => {
            crease(shader, renderer);
            if (calmNormals) applyCalmShading(shader, this.shading.calmShare);
            this.landCover.apply(shader);
            this.light.apply(shader, 'attribute');
        };
        this.meshes = [new Mesh(surface, material), new Mesh(base, new MeshLambertMaterial({ color: BASE_COLOR, flatShading: true }))];
        this.scene.add(...this.meshes);
        this.shown = model;
    }

    async setAppearance(appearance: SurfaceAppearance): Promise<void> {
        const mesh = this.meshes[0];
        if (!mesh) return;
        if (appearance.kind === 'vertex-colors') {
            mesh.geometry.setAttribute('color', new BufferAttribute(this.byCorner(appearance.colors, 3), 3));
            this.applyMaterial(mesh, undefined);
            return;
        }
        if (appearance.kind === 'facet-colors') {
            if (!this.corners) return;
            this.setGroundColors(mesh, appearance.colors);
            this.applyMaterial(mesh, undefined);
            return;
        }
        const isLandCover = appearance.kind === 'land-cover';
        // ImageBitmaps ignore WebGL's UNPACK_FLIP_Y, so flip while decoding (v = 1 is the northern edge)
        const bitmap = await createImageBitmap(appearance.image, { imageOrientation: 'flipY' });
        if (isLandCover) appearance.image.close();
        if (this.meshes[0] !== mesh) {
            bitmap.close();
            return;
        }
        const texture = new Texture(bitmap);
        texture.flipY = false;
        // the land cover holds shares, not colours: decoding them as sRGB would move and darken the edges
        texture.colorSpace = isLandCover ? NoColorSpace : SRGBColorSpace;
        texture.anisotropy = this.maxAnisotropy();
        texture.needsUpdate = true;
        if (isLandCover) {
            this.landCover.set(appearance.colors, appearance.forestSnow);
            this.setGroundColors(mesh, appearance.groundColors);
        }
        this.applyMaterial(mesh, texture, isLandCover);
    }

    setLight(light: TerrainLight): void {
        const model = this.shown;
        const surface = this.meshes[0]?.geometry;
        if (!model || !surface) return;
        this.light.set(light, model);
        // one light per facet on the low-poly surface (ADR-0024), per vertex on the full grid
        const values = this.corners ? facetLight(light, model) : vertexLight(light, model);
        const perVertex = this.corners ? 3 : 1;
        const bytes = new Uint8Array(values.length * perVertex);
        for (let i = 0; i < values.length / 2; i++) {
            for (let k = 0; k < perVertex; k++) {
                bytes[2 * (i * perVertex + k)] = Math.round(values[2 * i]! * 255);
                bytes[2 * (i * perVertex + k) + 1] = Math.round(values[2 * i + 1]! * 255);
            }
        }
        surface.setAttribute('terrainLight', new BufferAttribute(bytes, 2, true));
        for (const added of this.addedGround.values()) this.colorAddedGround(added);
        this.render();
    }

    /** Adds ground of a layer (`LayerGeometry.ground`), drawn with the material of the terrain; not rendered yet. */
    addGround(id: string, positions: Float32Array): void {
        const [model, terrain] = [this.shown, this.meshes[0]];
        if (!model || !terrain) return;
        const { min, max } = model.bounds;
        const corners = positions.length / 3;
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        // the outermost samples lie half a cell inside the texture, so the coordinates run between theirs
        const [u0, v0] = [model.uvs[0]!, model.uvs[1]!];
        const [u1, v1] = [model.uvs.at(-2)!, model.uvs.at(-1)!];
        const uvs = new Float32Array(corners * 2);
        for (let i = 0; i < corners; i++) {
            uvs[2 * i] = u0 + ((positions[3 * i]! - min.x) / (max.x - min.x)) * (u1 - u0);
            uvs[2 * i + 1] = v0 + ((positions[3 * i + 2]! - min.z) / (max.z - min.z)) * (v1 - v0);
        }
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, terrain.material);
        this.addedGround.set(id, mesh);
        this.colorAddedGround(mesh);
        this.scene.add(mesh);
    }

    removeGround(id: string): void {
        const ground = this.addedGround.get(id);
        if (!ground) return;
        // its material belongs to the terrain
        this.scene.remove(ground);
        ground.geometry.dispose();
        this.addedGround.delete(id);
    }

    dispose(): void {
        for (const id of this.addedGround.keys()) this.removeGround(id);
        this.disposeTexture();
        for (const mesh of this.meshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
        this.meshes = [];
        this.shown = undefined;
        this.corners = undefined;
        this.light.reset();
    }

    /** Takes colour and light of every flat face (one triangle, or two in a row) from the terrain below its first triangle. */
    private colorAddedGround(mesh: Mesh<BufferGeometry, MeshLambertMaterial>): void {
        const [model, terrain] = [this.shown, this.meshes[0]?.geometry];
        if (!model || !terrain) return;
        const { array: positions, count } = mesh.geometry.getAttribute('position');
        const colors = new Float32Array(count * 3);
        const light = new Uint8Array(count * 2);
        const from = { color: terrain.getAttribute('color').array, light: terrain.getAttribute('terrainLight').array };
        const { array: normals } = mesh.geometry.getAttribute('normal');
        let element = 0;
        for (let i = 0; i < count; i += 3) {
            const centre = (axis: number): number =>
                (positions[3 * i + axis]! + positions[3 * i + 3 + axis]! + positions[3 * i + 6 + axis]!) / 3;
            const goesOn = i > 0 && [0, 1, 2].every((axis) => Math.abs(normals[3 * i + axis]! - normals[3 * i - 3 + axis]!) < 0.02);
            if (!goesOn) element = terrainElementAt(model, centre(0), centre(2)) * (this.corners ? 3 : 1);
            for (let k = i; k < i + 3; k++) {
                for (let c = 0; c < 3; c++) colors[3 * k + c] = from.color[3 * element + c]!;
                for (let c = 0; c < 2; c++) light[2 * k + c] = from.light[2 * element + c]!;
            }
        }
        mesh.geometry.setAttribute('color', new BufferAttribute(colors, 3));
        mesh.geometry.setAttribute('terrainLight', new BufferAttribute(light, 2, true));
    }

    /** `values` (`size` per vertex) per triangle corner when the surface does not share vertices, else unchanged. */
    private byCorner(values: Float32Array, size: number): Float32Array {
        const corners = this.corners;
        if (!corners) return values;
        const out = new Float32Array(corners.length * size);
        // plain loops, no `subarray` per corner: this runs on the main thread for up to a million corners
        for (let i = 0; i < corners.length; i++) {
            for (let k = 0; k < size; k++) out[i * size + k] = values[corners[i]! * size + k]!;
        }
        return out;
    }

    /** Colours (sRGB) each facet, or each vertex if the surface shares its vertices. */
    private setGroundColors(mesh: Mesh<BufferGeometry, MeshLambertMaterial>, srgb: Float32Array): void {
        const linear = toLinear(srgb);
        if (!this.corners) {
            mesh.geometry.setAttribute('color', new BufferAttribute(linear, 3));
            return;
        }
        const colors = new Float32Array(linear.length * 3);
        for (let t = 0; t < linear.length / 3; t++) {
            for (let k = 0; k < 9; k++) colors[9 * t + k] = linear[3 * t + (k % 3)]!;
        }
        mesh.geometry.setAttribute('color', new BufferAttribute(colors, 3));
    }

    private applyMaterial(
        mesh: Mesh<BufferGeometry, MeshLambertMaterial>,
        texture: Texture<ImageBitmap> | undefined,
        isLandCover = false
    ): void {
        this.disposeTexture();
        this.texture = texture;
        mesh.material.map = texture ?? null;
        mesh.material.vertexColors = texture === undefined || isLandCover;
        mesh.material.defines = isLandCover ? { LAND_COVER: '' } : {};
        mesh.material.needsUpdate = true;
        for (const added of this.addedGround.values()) this.colorAddedGround(added);
        this.render();
    }

    private disposeTexture(): void {
        if (!this.texture) return;
        this.texture.dispose();
        this.texture.image.close();
        this.texture = undefined;
    }
}

/** The calm normals (`TerrainModel.calmNormals`) for the three corners of every triangle, at the exaggerated heights. */
function calmNormalsByCorner(normals: Int8Array, verticalExaggeration: number): Int8Array {
    const out = new Int8Array(normals.length * 3);
    for (let i = 0; i < normals.length; i += 3) {
        const x = normals[i]!;
        const y = normals[i + 1]!;
        const z = normals[i + 2]!;
        const [ex, ez] = [x * verticalExaggeration, z * verticalExaggeration];
        // turned by the exaggeration, not made longer: the length is the share of the calm normal
        const scale = verticalExaggeration === 1 ? 1 : Math.sqrt((x * x + y * y + z * z) / (ex * ex + y * y + ez * ez || 1));
        for (let k = 0; k < 3; k++) {
            out[3 * i + 3 * k] = Math.round(ex * scale);
            out[3 * i + 3 * k + 1] = Math.round(y * scale);
            out[3 * i + 3 * k + 2] = Math.round(ez * scale);
        }
    }
    return out;
}
