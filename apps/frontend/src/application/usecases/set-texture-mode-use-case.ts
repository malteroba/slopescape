import type { TextureModeStore } from '@/application/ports/texture-mode-store';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import type { TextureMode } from '@/domain/settings/texture-mode';

export class SetTextureModeUseCase {
    constructor(
        private readonly state: ViewerState,
        private readonly painter: Pick<SurfacePainter, 'paint'>,
        private readonly store: TextureModeStore
    ) {}

    async execute(mode: TextureMode): Promise<void> {
        if (mode === this.state.textureMode) return;
        this.state.textureMode = mode;
        this.store.save(mode);
        await this.painter.paint();
    }
}
