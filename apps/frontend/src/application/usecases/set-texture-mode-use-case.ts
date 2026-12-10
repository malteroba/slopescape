import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import type { TextureMode } from '@/domain/texture-mode';

export class SetTextureModeUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly painter: Pick<SurfacePainter, 'paint'>
    ) {}

    async execute(mode: TextureMode): Promise<void> {
        if (mode === this.state.textureMode) return;
        this.state.textureMode = mode;
        await this.painter.paint();
    }
}
