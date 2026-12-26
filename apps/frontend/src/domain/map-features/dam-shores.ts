import { type Region, pointInRegion } from '@/domain/geometry/polygon-2d';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { Dam } from '@/domain/map-data/dam';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { inPieces, layDams, middleOf, squareAcross } from '@/domain/map-features/dam-walls';
import { addFace } from '@/domain/map-features/tunnel-structures';
import type { Rgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { DamStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** The added surface lies this far below the one it continues, so that this hides it where both meet. */
const BELOW_M = 0.1;
/** Lower dips before the wall are left as they are. */
const MIN_DIP_M = 0.5;
/** The added surface reaches at most this many samples of the terrain (`sampleSpacing`) from the wall. */
const MAX_SAMPLES = 9;
/** Added ground takes its colours from the terrain. */
const NO_COLOR: Rgb = [0, 0, 0];

/** A level piece between the reservoir and a wall: its corners at the wall and, in the same order, away from it. */
export interface DamShore {
    corners: readonly [Vec3, Vec3, Vec3, Vec3];
    isWater: boolean;
}

/**
 * Pieces that lead the reservoir up to the walls (FR-FEAT-025). The terrain samples lie farther apart than a wall is thick, so
 * the terrain already falls before the wall towards the lower ground behind it, which left a gap between the water and the
 * wall. A piece is water if it borders on one of the `lakes`, else ground.
 */
export function layDamShores(dams: readonly Dam[], lakes: readonly Region[], model: TerrainModel, style: DamStyle): DamShore[] {
    const step = sampleSpacing(model);
    return layDams(dams, model, style).flatMap(({ sections }) => {
        const drawn = inPieces(sections, style.pieceLength);
        const across = squareAcross(drawn);
        const lines = drawn.map(({ upstream, upstreamM }, i) => {
            const at = (samples: number): Point2 => ({
                x: upstream.x - across[i]!.x * samples * step,
                z: upstream.z - across[i]!.z * samples * step,
            });
            const heights = Array.from({ length: MAX_SAMPLES + 1 }, (_, k) => terrainHeightAt(model, at(k).x, at(k).z));
            // the bed of a lake is lowered, so its level is taken from the terrain away from the wall
            return { at, heights, level: Math.min(upstreamM * model.verticalExaggeration, heights[MAX_SAMPLES]!) };
        });
        // not above the reservoir where the wall ends in the valley sides
        const reservoir = median(middleOf(lines.map((line) => line.level)));
        const edges = lines.map(({ at, heights, level: own }) => {
            const level = Math.min(own, reservoir);
            const last = heights.findLastIndex((height) => height < level - MIN_DIP_M);
            // one sample more, as the terrain between the lines may dip farther out
            const reach = last < 0 ? 0 : Math.min(last + 2, MAX_SAMPLES);
            return { at, reach, y: level - BELOW_M };
        });
        return edges.slice(1).flatMap((b, i): DamShore[] => {
            const a = edges[i]!;
            const reach = Math.max(a.reach, b.reach);
            if (reach === 0) return [];
            const isWater = lakes.some((lake) =>
                [reach, MAX_SAMPLES].some((k) => pointInRegion(a.at(k), lake) || pointInRegion(b.at(k), lake))
            );
            const corner = ({ at, y }: typeof a, samples: number): Vec3 => ({ ...at(samples), y });
            return [{ corners: [corner(a, 0), corner(b, 0), corner(b, reach), corner(a, reach)], isWater }];
        });
    });
}

/** The pieces that are not water, as triangles for `LayerGeometry.ground`. */
export function damShoreGround(shores: readonly DamShore[]): Float32Array {
    const builder = new SolidBuilder();
    for (const { corners, isWater } of shores) {
        if (isWater) continue;
        addFace(
            builder,
            corners.map(({ x, y, z }) => [x, y, z] as const),
            [0, 1, 0],
            NO_COLOR
        );
    }
    return builder.build().positions;
}

const median = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[values.length >> 1]!;
