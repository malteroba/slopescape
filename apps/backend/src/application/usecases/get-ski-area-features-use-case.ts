import type { SkiFeatureStore } from '@/application/ports/ski-feature-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError } from '@/domain/errors';
import { EMPTY_SKI_AREA_FEATURES, type SkiAreaFeatures } from '@/domain/ski-feature';

export interface SkiAreaFeaturesResult {
    readonly features: SkiAreaFeatures;
    readonly attribution: string;
}

/** Lifts and runs of a ski area (FR-FEAT-001/002). */
export class GetSkiAreaFeaturesUseCase {
    constructor(
        private readonly deps: { index: Pick<SkiAreaIndex, 'current'>; store: SkiFeatureStore },
        private readonly attribution: string
    ) {}

    /**
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     */
    async execute(skiAreaId: string): Promise<SkiAreaFeaturesResult> {
        if (!this.deps.index.current().byId.has(skiAreaId)) throw new SkiAreaNotFoundError(skiAreaId);
        const features = (await this.deps.store.load(skiAreaId)) ?? EMPTY_SKI_AREA_FEATURES;
        return { features, attribution: this.attribution };
    }
}
