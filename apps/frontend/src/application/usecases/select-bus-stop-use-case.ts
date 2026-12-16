import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';

/**
 * Selects a stop clicked in the stop list of a bus line: its flag on the map, the line kept, and the line's panel with that
 * stop marked (FR-FEAT-020).
 */
export class SelectBusStopUseCase {
    constructor(
        private readonly deps: { renderer: Pick<SceneRenderer, 'selectBusStop'>; details: Pick<FeatureDetailsView, 'showBusLine'> }
    ) {}

    execute(targetId: string, lineId: string): void {
        const info = this.deps.renderer.selectBusStop(targetId, lineId);
        if (info) this.deps.details.showBusLine(info, lineId);
    }
}
