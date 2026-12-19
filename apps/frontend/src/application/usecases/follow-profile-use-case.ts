import type { SceneRenderer } from '@/application/ports/scene-renderer';

/** Moves the flag of the selected run to the place read in its elevation profile (FR-FEAT-021). */
export class FollowProfileUseCase {
    constructor(private readonly renderer: Pick<SceneRenderer, 'moveSelectionFlag'>) {}

    execute(distanceM: number): void {
        this.renderer.moveSelectionFlag(distanceM);
    }
}
