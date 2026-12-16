import type { SceneRenderer } from '@/application/ports/scene-renderer';

/** Shows the flag of a stop hovered in the stop list of a bus line on the map, or removes it (`undefined`; FR-FEAT-020). */
export class PreviewBusStopUseCase {
    constructor(private readonly renderer: Pick<SceneRenderer, 'previewBusStop'>) {}

    execute(targetId: string | undefined): void {
        this.renderer.previewBusStop(targetId);
    }
}
