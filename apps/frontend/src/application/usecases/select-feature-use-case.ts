import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { FeatureInfo } from '@/domain/feature-info/feature-info';

/**
 * Shows the details of the lift, run or restaurant selected in the scene, or closes them (FR-FEAT-008): `undefined` when the
 * user clicks beside every feature or closes the panel. `distanceM`: where on its elevation profile a run was selected.
 */
export class SelectFeatureUseCase {
    constructor(private readonly deps: { renderer: Pick<SceneRenderer, 'clearFeatureSelection'>; details: FeatureDetailsView }) {}

    execute(info: FeatureInfo | undefined, distanceM?: number): void {
        if (info) {
            this.deps.details.show(info, distanceM);
            return;
        }
        this.deps.details.hide();
        this.deps.renderer.clearFeatureSelection();
    }
}
