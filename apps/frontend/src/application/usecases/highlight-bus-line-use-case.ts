import type { SceneRenderer } from '@/application/ports/scene-renderer';

/**
 * Shows the way of the bus line chosen in the details panel of a stop, alone, or hides it (`undefined`; FR-FEAT-020).
 */
export class HighlightBusLineUseCase {
    constructor(private readonly renderer: Pick<SceneRenderer, 'highlightBusLine'>) {}

    execute(id: string | undefined): void {
        this.renderer.highlightBusLine(id);
    }
}
