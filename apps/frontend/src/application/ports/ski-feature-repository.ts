import type { SkiAreaFeatures } from '@/domain/ski-feature';

export interface SkiFeatureRepository {
    /** Lifts and runs of a ski area. */
    load(skiAreaId: string): Promise<SkiAreaFeatures>;
}
