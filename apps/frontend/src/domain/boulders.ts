import type { Point2 } from './feature-layers';
import { hashString } from './hash';
import type { LandCoverFeature } from './land-cover';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { DEFAULT_RENDERING_STYLE, type RockStyle } from './rendering-style';
import { hexToRgb } from './ski-feature-style';
import { type Rgb, SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Corners of the boulders' waist; low-poly like the trees. */
const SIDES = 5;
/** Brightness deviation between boulders, as a fraction. */
const SHADE_VARIATION = 0.12;

interface PlacedBoulder {
    key: string;
    at: Point2;
    diameter: number;
}

/**
 * Boulders in bare-rock and scree areas (FR-FEAT-012) as irregular low-poly double pyramids, sunk into the terrain.
 * The areas are covered by a world-aligned grid of `rockSpacing` / `screeSpacing`; each cell holds one boulder at a
 * stable random position, kept if it lies inside the area (even-odd) and the terrain. Above `maxBoulders` a stable
 * random selection is kept. Sizes are true metres.
 */
export function buildBoulders(
    features: readonly LandCoverFeature[],
    model: TerrainModel,
    style: RockStyle = DEFAULT_RENDERING_STYLE.rocks
): SolidMesh {
    const builder = new SolidBuilder();
    const rgb = hexToRgb(style.color);
    for (const boulder of placeBoulders(features, model, style)) {
        builder.startObject();
        addBoulder(builder, boulder, model, rgb);
    }
    return builder.build();
}

function placeBoulders(features: readonly LandCoverFeature[], model: TerrainModel, style: RockStyle): PlacedBoulder[] {
    const projection = new LocalProjection(model.origin);
    const { min, max } = model.bounds;
    const seen = new Set<string>();
    const placed: PlacedBoulder[] = [];
    for (const feature of features) {
        if (feature.type !== 'area' || (feature.kind !== 'rock' && feature.kind !== 'scree')) continue;
        const spacing = feature.kind === 'rock' ? style.rockSpacing : style.screeSpacing;
        const size = feature.kind === 'rock' ? style.rockSize : style.screeSize;
        const rings = feature.rings.map((ring) =>
            ring.map((point) => {
                const { x, z } = projection.toLocal(point, 0);
                return { x, z };
            })
        );
        const points = rings.flat();
        if (points.length === 0) continue;
        const west = Math.max(Math.min(...points.map((p) => p.x)), min.x);
        const east = Math.min(Math.max(...points.map((p) => p.x)), max.x);
        const north = Math.max(Math.min(...points.map((p) => p.z)), min.z);
        const south = Math.min(Math.max(...points.map((p) => p.z)), max.z);
        for (let i = Math.floor(west / spacing); i * spacing <= east; i++) {
            for (let j = Math.floor(north / spacing); j * spacing <= south; j++) {
                const key = `${feature.kind}:${i}:${j}`;
                if (seen.has(key)) continue;
                const at = { x: (i + hashString(`${key}:x`)) * spacing, z: (j + hashString(`${key}:z`)) * spacing };
                if (at.x < min.x || at.x > max.x || at.z < min.z || at.z > max.z || !insideRings(at, rings)) continue;
                seen.add(key);
                const diameter = size * (1 + style.sizeVariation * (2 * hashString(`${key}:size`) - 1));
                placed.push({ key, at, diameter });
            }
        }
    }
    if (placed.length <= style.maxBoulders) return placed;
    return placed
        .map((boulder) => ({ boulder, rank: hashString(`${boulder.key}:rank`) }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, style.maxBoulders)
        .map(({ boulder }) => boulder);
}

/** Even-odd point-in-polygon test over all rings (open rings). */
export function insideRings(p: Point2, rings: readonly (readonly Point2[])[]): boolean {
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
            const a = ring[i]!;
            const b = ring[k]!;
            if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
        }
    }
    return inside;
}

/** A waist ring of `SIDES` corners slightly above the ground, an off-centre top and a bottom below the ground. */
function addBoulder(builder: SolidBuilder, boulder: PlacedBoulder, model: TerrainModel, base: Rgb): void {
    const { key, at, diameter } = boulder;
    const radius = diameter / 2;
    const random = (salt: string): number => hashString(`${key}:${salt}`);
    const shade = 1 + SHADE_VARIATION * (2 * random('shade') - 1);
    const rgb: Rgb = [Math.min(base[0] * shade, 1), Math.min(base[1] * shade, 1), Math.min(base[2] * shade, 1)];
    const turn = random('turn');
    // counter-clockwise seen from above (x east, z south), so that the faces point outwards
    const ring = Array.from({ length: SIDES }, (_, i) => {
        const angle = (-2 * Math.PI * (i + turn + 0.3 * (random(`a${i}`) - 0.5))) / SIDES;
        const r = radius * (0.75 + 0.35 * random(`r${i}`));
        const x = at.x + r * Math.cos(angle);
        const z = at.z + r * Math.sin(angle);
        return [x, terrainHeightAt(model, x, z) + radius * (0.1 + 0.3 * random(`y${i}`)), z];
    });
    const heights = ring.map((p) => p[1]!);
    // above the highest corner so that the boulder stays convex on steep slopes
    const top = [
        at.x + radius * 0.3 * (random('tx') - 0.5),
        Math.max(...heights) + radius * (0.5 + 0.5 * random('top')),
        at.z + radius * 0.3 * (random('tz') - 0.5),
    ];
    const lowest = Math.min(...heights);
    const bottom = [at.x, lowest - radius * 0.8, at.z];
    ring.forEach((a, i) => {
        const b = ring[(i + 1) % SIDES]!;
        builder.addTriangle(a, b, top, rgb);
        builder.addTriangle(b, a, bottom, rgb);
    });
}
