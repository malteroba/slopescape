import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import type { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import type { TextureMode } from '@/domain/settings/texture-mode';
import { pullToClose } from './pull-to-close';

const TEXTURE_MODE_LABELS: Record<TextureMode, string> = {
    landcover: 'Terrain',
    aerial: 'Aerial',
    topo: 'OpenTopoMap',
    slope: 'Slope angle',
    temperature: 'Temperature',
    elevation: 'Elevation',
};

/**
 * Modes offered in the panel. The others stay reachable with `?texture=` (FR-TEX-007): aerial and OpenTopoMap, which help
 * comparing the model with reality while it is developed, and the elevation colours (the placeholder while the land cover
 * loads). The button then shows that mode and no tile is checked.
 */
const SELECTABLE_TEXTURE_MODES: readonly TextureMode[] = ['landcover', 'slope', 'temperature'];

/**
 * Layer button with a panel of tiles, one per texture mode (map-app style). The button shows a preview of the
 * current mode (`data-mode`, styled in CSS); the panel stays open while switching, so modes can be compared, and
 * closes with the button, Escape or a click elsewhere. Forwards the chosen mode to the use case. Further sections
 * (`addSection`) follow the tiles in the panel. On phones the panel is a bottom sheet (CSS) with a header that only shows
 * there: grabber, title and ×; pulling the header down closes it too.
 */
export class DomTextureModeSelector {
    private readonly toggle: HTMLButtonElement;
    private readonly panel: HTMLDivElement;
    /** The scrolling part of the panel: tiles and sections. */
    private readonly content: HTMLDivElement;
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
        this.content = doc.createElement('div');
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
        this.content.className = 'layer-content';
        this.content.prepend(this.modes);
        const header = this.createHeader();
        this.panel.replaceChildren(header, this.content);
        pullToClose(this.panel, header, () => this.setOpen(false));
        this.root.replaceChildren(this.toggle);
        // not inside the fixed `#bottom`, whose stacking context would keep it behind the cards' sheet on phones
        doc.body.append(this.panel);
        this.setOpen(false);
        this.show(this.mode);

        this.toggle.addEventListener('click', () => this.setOpen(this.panel.hidden !== false));
        this.tiles.forEach((tile, k) => tile.addEventListener('click', () => this.choose(SELECTABLE_TEXTURE_MODES[k]!)));
        const closeOnEscape = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape' || this.panel.hidden) return;
            this.setOpen(false);
            this.toggle.focus();
        };
        this.root.addEventListener('keydown', closeOnEscape);
        this.panel.addEventListener('keydown', closeOnEscape);
        const closeOnPressElsewhere = (event: Event): void => {
            const target = event.target as Node | null;
            if (!this.panel.hidden && !this.root.contains(target) && !this.panel.contains(target)) this.setOpen(false);
        };
        doc.addEventListener('pointerdown', closeOnPressElsewhere);
        // buttons pressed with the keyboard, e.g. the one of the menu, only send a click
        doc.addEventListener('click', closeOnPressElsewhere);
    }

    /** Adds a further section below the texture tiles, e.g. the run categories. */
    addSection(section: HTMLElement): void {
        this.content.append(section);
    }

    /** Header of the sheet on phones; hidden on wide screens. */
    private createHeader(): HTMLElement {
        const doc = this.root.ownerDocument;
        const header = doc.createElement('header');
        header.className = 'layer-header';
        const grabber = doc.createElement('div');
        grabber.className = 'sheet-grabber';
        grabber.setAttribute('aria-hidden', 'true');
        const title = doc.createElement('h2');
        title.textContent = 'Layers';
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'icon-button';
        close.setAttribute('aria-label', 'Close');
        close.append(createIcon(doc, faXmark));
        close.addEventListener('click', () => {
            this.setOpen(false);
            this.toggle.focus();
        });
        header.append(grabber, title, close);
        return header;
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
        if (open) this.content.scrollTop = 0;
        this.panel.hidden = !open;
        this.toggle.setAttribute('aria-expanded', String(open));
    }
}
