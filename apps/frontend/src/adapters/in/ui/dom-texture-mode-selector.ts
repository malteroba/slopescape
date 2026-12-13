import type { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import type { TextureMode } from '@/domain/texture-mode';

export const TEXTURE_MODE_LABELS: Record<TextureMode, string> = {
    landcover: 'Terrain',
    aerial: 'Aerial',
    topo: 'OpenTopoMap',
    osm: 'OpenStreetMap',
    slope: 'Slope angle',
    elevation: 'Elevation',
};

/**
 * Modes offered in the panel; aerial and OpenTopoMap help comparing the model with reality while it is developed.
 * OSM and the elevation colours (the placeholder while the land cover loads) stay reachable with `?texture=`
 * (FR-TEX-007), the button then shows that mode and no tile is checked.
 */
export const SELECTABLE_TEXTURE_MODES: readonly TextureMode[] = ['landcover', 'aerial', 'topo', 'slope'];

/**
 * Layer button with a panel of tiles, one per texture mode (map-app style). The button shows a preview of the
 * current mode (`data-mode`, styled in CSS); the panel stays open while switching, so modes can be compared, and
 * closes with the button, Escape or a click elsewhere. Forwards the chosen mode to the use case. Further sections
 * (`addSection`) follow the tiles in the panel.
 */
export class DomTextureModeSelector {
    private readonly toggle: HTMLButtonElement;
    private readonly panel: HTMLDivElement;
    private readonly modes: HTMLDivElement;
    private readonly tiles: HTMLButtonElement[];
    private mode: TextureMode;

    constructor(
        private readonly root: HTMLElement,
        private readonly setTextureMode: Pick<SetTextureModeUseCase, 'execute'>,
        initialMode: TextureMode
    ) {
        const doc = root.ownerDocument;
        this.mode = initialMode;
        this.toggle = doc.createElement('button');
        this.panel = doc.createElement('div');
        this.modes = doc.createElement('div');
        this.tiles = SELECTABLE_TEXTURE_MODES.map((mode) => {
            const tile = doc.createElement('button');
            tile.type = 'button';
            tile.className = 'layer-tile';
            tile.dataset['mode'] = mode;
            tile.setAttribute('role', 'radio');
            const preview = doc.createElement('span');
            preview.className = 'layer-preview';
            const label = doc.createElement('span');
            label.textContent = TEXTURE_MODE_LABELS[mode];
            tile.append(preview, label);
            return tile;
        });
    }

    start(): void {
        const doc = this.root.ownerDocument;
        const panelId = `${this.root.id || 'layers'}-panel`;
        this.toggle.type = 'button';
        this.toggle.className = 'layer-toggle';
        this.toggle.setAttribute('aria-controls', panelId);
        const preview = doc.createElement('span');
        preview.className = 'layer-preview';
        const label = doc.createElement('span');
        label.textContent = 'Layers';
        this.toggle.append(preview, label);

        this.panel.id = panelId;
        this.panel.className = 'layer-panel';
        this.modes.className = 'layer-modes';
        this.modes.setAttribute('role', 'radiogroup');
        this.modes.setAttribute('aria-label', 'Surface texture');
        this.modes.append(...this.tiles);
        this.panel.prepend(this.modes);
        this.root.replaceChildren(this.toggle, this.panel);
        this.setOpen(false);
        this.show(this.mode);

        this.toggle.addEventListener('click', () => this.setOpen(this.panel.hidden !== false));
        this.tiles.forEach((tile, k) => tile.addEventListener('click', () => this.choose(SELECTABLE_TEXTURE_MODES[k]!)));
        this.root.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || this.panel.hidden) return;
            this.setOpen(false);
            this.toggle.focus();
        });
        doc.addEventListener('pointerdown', (event) => {
            if (!this.panel.hidden && !this.root.contains(event.target as Node | null)) this.setOpen(false);
        });
    }

    /** Adds a further section below the texture tiles, e.g. the run categories. */
    addSection(section: HTMLElement): void {
        this.panel.append(section);
    }

    private choose(mode: TextureMode): void {
        if (mode === this.mode) return;
        this.show(mode);
        void this.setTextureMode.execute(mode);
    }

    private show(mode: TextureMode): void {
        this.mode = mode;
        this.toggle.dataset['mode'] = mode;
        this.toggle.setAttribute('aria-label', `Layers: ${TEXTURE_MODE_LABELS[mode]}`);
        for (const tile of this.tiles) tile.setAttribute('aria-checked', String(tile.dataset['mode'] === mode));
    }

    private setOpen(open: boolean): void {
        this.panel.hidden = !open;
        this.toggle.setAttribute('aria-expanded', String(open));
    }
}
