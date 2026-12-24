import type { ViewStore } from '@/application/ports/view-store';
import type { ViewerState } from '@/application/services/viewer-state';
import type { ViewState } from '@/domain/view/view-state';

/** Saves the camera view of the current region once the camera comes to rest, so a reload restores it (FR-CAM-007). */
export class RememberViewUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly store: ViewStore
    ) {}

    execute(view: ViewState): void {
        const terrain = this.state.terrain;
        if (terrain) this.store.save(terrain.bbox, view);
    }
}
