import { formatLength } from './feature-info';
import { type Point2, clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import { LocalProjection } from './local-projection';
import type { HexColor, RunColors } from './rendering-style';
import type { SkiAreaStatistics } from './ski-area';
import type { SkiFeature } from './ski-feature';
import { DIFFICULTY_ORDER, difficultyName } from './ski-feature-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Key for downhill runs without a difficulty, as in OpenSkiData's statistics. */
const OTHER = 'other';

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

/** True if the statistics have run lengths and an elevation range, so nothing needs to be computed. */
export function isCompleteStatistics(statistics: SkiAreaStatistics | undefined): boolean {
    return (
        statistics !== undefined &&
        hasRated(statistics.runLengthKm) &&
        statistics.minElevationM !== undefined &&
        statistics.maxElevationM !== undefined
    );
}

/** The figures to show, from the statistics; parts missing there are taken from `fallback` (computed). */
export function skiAreaFigures(statistics: SkiAreaStatistics | undefined, colors: RunColors, fallback?: SkiAreaStatistics): SkiAreaFigures {
    const lengths = statistics && hasRated(statistics.runLengthKm) ? statistics.runLengthKm : (fallback?.runLengthKm ?? {});
    const hasElevation = statistics?.minElevationM !== undefined && statistics.maxElevationM !== undefined;
    const elevation = hasElevation ? statistics : fallback;
    const runLengths = Object.entries(lengths)
        .filter(([difficulty, km]) => difficulty !== OTHER && km > 0)
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([difficulty, lengthKm]) => ({
            difficulty,
            label: difficultyName(difficulty),
            color: colors.difficulty[difficulty] ?? colors.unknown,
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

const rank = (difficulty: string): number => {
    const index = DIFFICULTY_ORDER.indexOf(difficulty);
    return index >= 0 ? index : DIFFICULTY_ORDER.length;
};

/** True if there are lengths of runs with a difficulty. */
const hasRated = (lengths: Readonly<Record<string, number>>): boolean =>
    Object.entries(lengths).some(([difficulty, km]) => difficulty !== OTHER && km > 0);

/**
 * Statistics computed from the loaded lifts and runs, for ski areas OpenSkiData has none for (FR-SEARCH-013): the
 * length of the downhill runs mapped as lines along the slope by difficulty, and the elevation range of the lifts and
 * runs on the terrain. Only the part inside the terrain counts (an excerpt of a large ski area).
 */
export function computeSkiAreaStatistics(features: readonly SkiFeature[], model: TerrainModel): SkiAreaStatistics {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const heightOf = (p: Point2): number => terrainHeightAt(model, p.x, p.z) / model.verticalExaggeration;
    const lengthsM = new Map<string, number>();
    let min = Infinity;
    let max = -Infinity;
    for (const feature of features) {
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
            const difficulty = feature.difficulty ?? OTHER;
            lengthsM.set(difficulty, (lengthsM.get(difficulty) ?? 0) + length);
        }
    }
    return {
        runLengthKm: Object.fromEntries([...lengthsM].map(([difficulty, m]) => [difficulty, m / 1000])),
        ...(min <= max && { minElevationM: min, maxElevationM: max }),
    };
}

/** `12.4 km` from kilometres. */
export const formatKm = (km: number): string => formatLength(km * 1000);
