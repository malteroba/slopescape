import type { SkiFeatureStore } from '@/application/ports/ski-feature-store';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError } from '@/domain/errors';
import { withoutRunsAlongLifts } from '@/domain/runs-along-lifts';
import { EMPTY_SKI_AREA_FEATURES, type SkiAreaFeatures } from '@/domain/ski-feature';

export interface SkiAreaFeaturesResult {
    readonly features: SkiAreaFeatures;
    readonly attribution: string;
}

export interface GetSkiAreaFeaturesOptions {
    /** Leaves out the lifts and runs of neighbouring ski areas that are not connected and cut by the region (ADR-0035). */
    hideCutNeighbours: boolean;
}

/** Lifts and runs of a ski area and its neighbours (FR-FEAT-001/002), without runs that only follow lifts. */
export class GetSkiAreaFeaturesUseCase {
    constructor(
        private readonly deps: { index: Pick<SkiAreaIndex, 'current'>; store: SkiFeatureStore },
        private readonly attribution: string,
        private readonly options: GetSkiAreaFeaturesOptions
    ) {}

    /**
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     */
    async execute(skiAreaId: string): Promise<SkiAreaFeaturesResult> {
        if (!this.deps.index.current().byId.has(skiAreaId)) throw new SkiAreaNotFoundError(skiAreaId);
        const stored = (await this.deps.store.load(skiAreaId)) ?? EMPTY_SKI_AREA_FEATURES;
        const features = this.options.hideCutNeighbours ? withoutCutNeighbours(stored) : stored;
        return { features: withoutRunsAlongLifts(features), attribution: this.attribution };
    }
}

const withoutCutNeighbours = ({ lifts, runs }: SkiAreaFeatures): SkiAreaFeatures => ({
    lifts: lifts.filter((lift) => lift.neighbour !== 'cut'),
    runs: runs.filter((run) => run.neighbour !== 'cut'),
});
