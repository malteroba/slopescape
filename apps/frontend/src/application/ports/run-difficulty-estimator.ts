import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

export interface RunDifficultyEstimateOptions {
    /** Aborted when the estimate is no longer needed (a newer selection); the result then rejects. */
    signal?: AbortSignal;
}

/**
 * Estimates the missing difficulties of a ski area's runs on the terrain (`withEstimatedDifficulties`, Q11), possibly
 * in another thread (ADR-0021, ADR-0032).
 */
export interface RunDifficultyEstimator {
    estimate(features: readonly SkiFeature[], model: TerrainModel, options?: RunDifficultyEstimateOptions): Promise<SkiFeature[]>;
}
