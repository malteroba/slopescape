import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { ViewerState } from '@/application/services/viewer-state';

export class ResetViewUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly renderer: SceneRenderer
    ) {}

    /** Moves the camera back to the initial view of the current terrain; no-op while nothing is loaded. */
    execute(): void {
        const view = this.state.initialView;
        if (view) this.renderer.setView(view);
    }
}
