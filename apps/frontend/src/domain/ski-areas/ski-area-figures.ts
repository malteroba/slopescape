import { LocalProjection } from '@/domain/geometry/local-projection';
import { clipToBounds, densify, project } from '@/domain/geometry/polyline';
import type { RunConvention, SkiFeature } from '@/domain/map-data/ski-feature';
import type { HexColor } from '@/domain/shared/color';
import type { Point2 } from '@/domain/shared/point';
import { DIFFICULTY_ORDER, difficultyColor, difficultyName } from '@/domain/ski/ski-feature-style';
import type { RunColors } from '@/domain/style/rendering-style';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';
import type { SkiAreaStatistics } from './ski-area';

/** Key for downhill runs without a difficulty, as in OpenSkiData's statistics. */
export const UNRATED_RUNS = 'other';

/** One line of the run lengths in the ski-area panel. */
export interface RunLengthFigure {
    difficulty: string;
    label: string;
    color: HexColor;
    lengthKm: number;
}

/** What the ski-area panel shows (FR-SEARCH-013). */
export interface SkiAreaFigures {
    /** By difficulty, the easiest first; only lengths above 0. Runs without difficulty are left out (often missing data). */
    runLengths: RunLengthFigure[];
    totalRunKm?: number;
    minElevationM?: number;
    maxElevationM?: number;
}

/** Statistics computed from the loaded lifts and runs (`computeSkiAreaStatistics`). */
export interface ComputedSkiAreaStatistics extends SkiAreaStatistics {
    /** The part of `runLengthKm` of runs with an estimated difficulty (`difficultyEstimate`), by that difficulty. */
    estimatedRunLengthKm: Readonly<Record<string, number>>;
}

/**
 * True if the statistics have run lengths and an elevation range, so nothing needs to be computed (apart from the
 * runs with an estimated difficulty, see `skiAreaFigures`).
 */
export function isCompleteStatistics(statistics: SkiAreaStatistics | undefined): boolean {
    return (
        statistics !== undefined &&
        hasRated(statistics.runLengthKm) &&
        statistics.minElevationM !== undefined &&
        statistics.maxElevationM !== undefined
    );
}

/**
 * The figures to show, from the statistics; parts missing there are taken from `computed`. Runs with an estimated
 * difficulty count with it (Q11): OpenSkiData's lengths get the computed lengths of those runs added.
 */
export function skiAreaFigures(
    statistics: SkiAreaStatistics | undefined,
    colors: RunColors,
    computed?: ComputedSkiAreaStatistics,
    convention?: RunConvention
): SkiAreaFigures {
    const lengths =
        statistics && hasRated(statistics.runLengthKm)
            ? addLengths(statistics.runLengthKm, computed?.estimatedRunLengthKm ?? {})
            : (computed?.runLengthKm ?? {});
    const hasElevation = statistics?.minElevationM !== undefined && statistics.maxElevationM !== undefined;
    const elevation = hasElevation ? statistics : computed;
    const runLengths = Object.entries(lengths)
        .filter(([difficulty, km]) => difficulty !== UNRATED_RUNS && km > 0)
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([difficulty, lengthKm]) => ({
            difficulty,
            label: difficultyName(difficulty),
            color: difficultyColor(difficulty, colors, convention),
            lengthKm,
        }));
    const total = runLengths.reduce((sum, figure) => sum + figure.lengthKm, 0);
    return {
        runLengths,
        ...(total > 0 && { totalRunKm: total }),
        ...(elevation?.minElevationM !== undefined && { minElevationM: elevation.minElevationM }),
        ...(elevation?.maxElevationM !== undefined && { maxElevationM: elevation.maxElevationM }),
    };
}

function addLengths(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): Record<string, number> {
    const sum: Record<string, number> = { ...a };
    for (const [difficulty, km] of Object.entries(b)) sum[difficulty] = (sum[difficulty] ?? 0) + km;
    return sum;
}

const rank = (difficulty: string): number => {
    const index = DIFFICULTY_ORDER.indexOf(difficulty);
    return index >= 0 ? index : DIFFICULTY_ORDER.length;
};

/** True if there are lengths of runs with a difficulty. */
const hasRated = (lengths: Readonly<Record<string, number>>): boolean =>
    Object.entries(lengths).some(([difficulty, km]) => difficulty !== UNRATED_RUNS && km > 0);

/**
 * Statistics computed from the loaded lifts and runs, for what OpenSkiData lacks (FR-SEARCH-013): the length of the
 * downhill runs mapped as lines along the slope by difficulty (estimated difficulties included and also summed on
 * their own), and the elevation range of the lifts and runs on the terrain. Only the part inside the terrain counts
 * (an excerpt of a large ski area), and nothing of neighbouring ski areas.
 */
export function computeSkiAreaStatistics(features: readonly SkiFeature[], model: TerrainModel): ComputedSkiAreaStatistics {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const heightOf = (p: Point2): number => terrainHeightAt(model, p.x, p.z) / model.verticalExaggeration;
    const lengthsM = new Map<string, number>();
    const estimatedM = new Map<string, number>();
    let min = Infinity;
    let max = -Infinity;
    for (const feature of features) {
        if (feature.neighbour) continue;
        if (feature.kind === 'run' && (feature.tunnel || !feature.uses.includes('downhill'))) continue;
        for (const piece of feature.lines.flatMap((line) => clipToBounds(project(line, projection), model.bounds))) {
            const points = densify(piece, spacing);
            const heights = points.map(heightOf);
            for (const h of heights) {
                min = Math.min(min, h);
                max = Math.max(max, h);
            }
            if (feature.kind !== 'run' || feature.isArea) continue;
            let length = 0;
            for (let i = 1; i < points.length; i++) {
                length += Math.hypot(points[i]!.x - points[i - 1]!.x, heights[i]! - heights[i - 1]!, points[i]!.z - points[i - 1]!.z);
            }
            const difficulty = feature.difficulty ?? UNRATED_RUNS;
            lengthsM.set(difficulty, (lengthsM.get(difficulty) ?? 0) + length);
            if (feature.difficultyEstimate !== undefined) estimatedM.set(difficulty, (estimatedM.get(difficulty) ?? 0) + length);
        }
    }
    const km = (lengths: Map<string, number>): Record<string, number> =>
        Object.fromEntries([...lengths].map(([difficulty, m]) => [difficulty, m / 1000]));
    return {
        runLengthKm: km(lengthsM),
        estimatedRunLengthKm: km(estimatedM),
        ...(min <= max && { minElevationM: min, maxElevationM: max }),
    };
}
