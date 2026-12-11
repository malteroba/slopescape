import type { SkiAreaFeatures } from '@/domain/ski-feature';

/** Lifts and runs per ski area, written by the import (ADR-0008). */
export interface SkiFeatureStore {
    save(skiAreaId: string, features: SkiAreaFeatures): Promise<void>;
    /** `undefined` if nothing was stored for the ski area. */
    load(skiAreaId: string): Promise<SkiAreaFeatures | undefined>;
}
