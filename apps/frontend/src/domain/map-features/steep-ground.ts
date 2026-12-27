import { ISO, MaskGrid, keepOffIso } from '@/domain/geometry/mask-grid';
import { groupRings, traceOutlines } from '@/domain/geometry/mask-outline';
import { reliefSlopes } from '@/domain/terrain/ground-relief';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { ForestAisle } from './forest-aisles';

/** Steep patches smaller than this keep their forest, and gentler ones in steep faces get none: no speckled faces. */
const MIN_PATCH_M2 = 3000;
/** Degrees over which the value of a sample goes from 0 to 1; only places the outline between two samples. */
const BLEND_DEGREES = 20;

/**
 * Ground steeper than `maxSlopeDegrees`, where no forest is shown, as areas in the local frame of `model`. The slope is that of
 * the face (`reliefSlopes`), so single samples do not count. Shared by the forest canopy and the land-cover texture.
 */
export function steepGround(model: TerrainModel, maxSlopeDegrees: number, slopes: Float32Array = reliefSlopes(model)): ForestAisle[] {
    const { width, height, bounds } = model;
    if (!slopes.some((slope) => slope > maxSlopeDegrees)) return [];
    const grid = new MaskGrid(bounds, 0, { nx: width, nz: height });
    const steep = slopes.map((slope) => Math.min(Math.max(ISO + (slope - maxSlopeDegrees) / BLEND_DEGREES, 0), 1));
    keepOffIso(steep);
    grid.removeSmallPatches(steep, ISO, MIN_PATCH_M2);
    const gentle = steep.map((value) => 1 - value);
    grid.removeSmallPatches(gentle, ISO, MIN_PATCH_M2);

    // one more row and column of gentle ground on every side, so that the outlines close at the border of the region
    const [nx, nz] = [width + 2, height + 2];
    const framed = new Float32Array(nx * nz);
    for (let i = 0; i < gentle.length; i++) framed[(Math.floor(i / width) + 1) * nx + (i % width) + 1] = 1 - gentle[i]!;
    const rings = traceOutlines({ nx, nz, x: (i) => grid.x(i - 1), z: (j) => grid.z(j - 1) }, framed, ISO);
    return groupRings(rings).map(({ outer, holes }) => ({ type: 'area', rings: [outer, ...holes] }));
}
