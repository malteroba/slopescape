import type { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import { TEXTURE_MODES, type TextureMode } from '@/domain/texture-mode';

export const TEXTURE_MODE_LABELS: Record<TextureMode, string> = {
    landcover: 'Land cover',
    aerial: 'Aerial',
    topo: 'OpenTopoMap',
    osm: 'OpenStreetMap',
    slope: 'Slope angle',
    elevation: 'Elevation',
};

const isTextureMode = (value: string): value is TextureMode => (TEXTURE_MODES as readonly string[]).includes(value);

/** Fills a `<select>` with the texture modes and forwards changes to the use case. */
export class DomTextureModeSelector {
    constructor(
        private readonly select: HTMLSelectElement,
        private readonly setTextureMode: Pick<SetTextureModeUseCase, 'execute'>,
        private readonly initialMode: TextureMode
    ) {}

    start(): void {
        this.select.replaceChildren(
            ...TEXTURE_MODES.map((mode) => {
                const option = this.select.ownerDocument.createElement('option');
                option.value = mode;
                option.textContent = TEXTURE_MODE_LABELS[mode];
                return option;
            })
        );
        this.select.value = this.initialMode;
        this.select.addEventListener('change', () => {
            if (isTextureMode(this.select.value)) void this.setTextureMode.execute(this.select.value);
        });
    }
}
