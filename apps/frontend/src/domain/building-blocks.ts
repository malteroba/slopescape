import earcut from 'earcut';
import type { Building } from './building';
import type { Point2 } from './feature-layers';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { type BuildingStyle, DEFAULT_RENDERING_STYLE, type HexColor } from './rendering-style';
import { hexToRgb } from './ski-feature-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Blocks reach this far below the lowest ground point so that they do not float on slopes. */
const FOUNDATION_M = 1;
/** Minimum height of a block's roof above the highest ground point. */
const MIN_CLEARANCE_M = 1;

/**
 * Turns buildings into flat-roofed blocks on the terrain (FR-FEAT-004): footprints are extruded, points become
 * oriented boxes. Heights are true metres, not exaggerated. Lift stations reach at least up to the lift cables
 * (`cableHeight` above their highest ground point). Buildings not entirely on the terrain are skipped.
 */
export function buildBuildingBlocks(
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle = DEFAULT_RENDERING_STYLE.buildings,
    cableHeight: number = DEFAULT_RENDERING_STYLE.lifts.cableHeight
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const builder = new SolidBuilder();
    for (const building of buildings) {
        const footprint = footprintOf(building, projection, style);
        if (footprint.length < 3 || !footprint.every((p) => inside(p, model))) continue;
        const ground = footprint.map((p) => terrainHeightAt(model, p.x, p.z));
        const low = Math.min(...ground);
        const high = Math.max(...ground);
        const clearance = building.category === 'lift-station' ? Math.max(cableHeight, MIN_CLEARANCE_M) : MIN_CLEARANCE_M;
        const top = Math.max(low + heightOf(building, style), high + clearance);
        builder.addPrism(footprint, low - FOUNDATION_M, top, style.colors[building.category]);
    }
    return builder.build();
}

function heightOf(building: Building, style: BuildingStyle): number {
    if (building.height !== undefined) return building.height;
    if (building.levels !== undefined) return building.levels * style.levelHeight;
    return building.shape.type === 'point' ? style.liftStation.height : style.defaultHeights[building.category];
}

function footprintOf(building: Building, projection: LocalProjection, style: BuildingStyle): Point2[] {
    const { shape } = building;
    if (shape.type === 'footprint') {
        const ring = shape.ring.map((point) => {
            const { x, z } = projection.toLocal(point, 0);
            return { x, z };
        });
        const first = ring[0];
        const last = ring.at(-1);
        if (first && last && ring.length > 1 && first.x === last.x && first.z === last.z) ring.pop();
        return ring;
    }
    const { x, z } = projection.toLocal(shape.position, 0);
    const bearing = ((shape.bearingDeg ?? 0) * Math.PI) / 180;
    // along the lift: north is -z, east is +x
    const along = { x: Math.sin(bearing), z: -Math.cos(bearing) };
    const across = { x: -along.z, z: along.x };
    const l = style.liftStation.length / 2;
    const w = style.liftStation.width / 2;
    return [
        [l, w],
        [l, -w],
        [-l, -w],
        [-l, w],
    ].map(([a, c]) => ({ x: x + along.x * a! + across.x * c!, z: z + along.z * a! + across.z * c! }));
}

function inside(p: Point2, model: TerrainModel): boolean {
    const { min, max } = model.bounds;
    return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;
}

/**
 * Twice the signed area in the x/z plane; negative when the ring runs counter-clockwise seen from above
 * (+y looking down, x east, z south).
 */
function signedArea(ring: readonly Point2[]): number {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        sum += a.x * b.z - b.x * a.z;
    }
    return sum;
}

class SolidBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];

    /** Walls and a flat roof; the ring may run either way round and must not be closed. */
    addPrism(footprint: readonly Point2[], bottom: number, top: number, color: HexColor): void {
        const area = signedArea(footprint);
        if (area === 0) return;
        const ring = area > 0 ? [...footprint].reverse() : footprint;
        const rgb = hexToRgb(color);
        const triangles = earcut(ring.flatMap((p) => [p.x, p.z]));
        for (let i = 0; i < triangles.length; i += 3) {
            const a = ring[triangles[i]!]!;
            let [b, c] = [ring[triangles[i + 1]!]!, ring[triangles[i + 2]!]!];
            // earcut does not guarantee the winding; the roof must face up
            if (signedArea([a, b, c]) > 0) [b, c] = [c, b];
            this.addTriangle([a.x, top, a.z], [b.x, top, b.z], [c.x, top, c.z], rgb);
        }
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i]!;
            const b = ring[(i + 1) % ring.length]!;
            this.addTriangle([a.x, bottom, a.z], [b.x, bottom, b.z], [b.x, top, b.z], rgb);
            this.addTriangle([a.x, bottom, a.z], [b.x, top, b.z], [a.x, top, a.z], rgb);
        }
    }

    build(): SolidMesh {
        return { positions: Float32Array.from(this.positions), colors: Float32Array.from(this.colors) };
    }

    private addTriangle(a: number[], b: number[], c: number[], rgb: number[]): void {
        this.positions.push(...a, ...b, ...c);
        this.colors.push(...rgb, ...rgb, ...rgb);
    }
}
