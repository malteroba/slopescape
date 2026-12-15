import { type IconDefinition, faBeerMugEmpty, faBurger, faHouseChimney, faMugHot, faUtensils } from '@fortawesome/free-solid-svg-icons';
import { type PerspectiveCamera, Vector3 } from 'three';
import { createIcon } from '@/adapters/out/dom/icons';
import type { Label, PinIcon } from '@/domain/labels';
import type { LabelStyle } from '@/domain/rendering-style';

/** Font Awesome icons of the restaurant pins (ADR-0029). */
const PIN_ICONS: Readonly<Record<PinIcon, IconDefinition>> = {
    'restaurant': faUtensils,
    'hut': faHouseChimney,
    'cafe': faMugHot,
    'bar': faBeerMugEmpty,
    'fast-food': faBurger,
};

interface Entry {
    label: Label;
    element: HTMLElement;
}

/**
 * Flags as DOM elements over the canvas: a pole upright on the screen, standing on the projected foot point, with a
 * translucent, blurred panel (`backdrop-filter`) at its top. Pole and panel are one element, so they stay together;
 * it is scaled around the foot, smaller with the distance.
 * The pole is `poleHeightFactor` times as high as the panel, at least `minPoleHeight` rem. Flags behind the camera,
 * out of view or farther than `maxDistance` are hidden; overlapping flags all show, the nearer ones in front (a
 * declutter step made flags flicker while the camera moved).
 * Pins (restaurants) are round icons centred on their point, shown up to `pinMaxDistance`; the pin of the hovered or
 * selected restaurant is hidden behind its flag (`hide`).
 */
export class HtmlLabelView {
    private readonly overlay: HTMLElement;
    private readonly layers = new Map<string, Entry[]>();
    private entries: Entry[] = [];
    private readonly projected = new Vector3();
    private hidden: ReadonlySet<string> = new Set();

    constructor(
        container: HTMLElement,
        private readonly style: Omit<LabelStyle, 'peakTopFraction' | 'peakDominance'>
    ) {
        this.overlay = document.createElement('div');
        this.overlay.className = 'label-overlay';
        container.appendChild(this.overlay);
    }

    show(layerId: string, labels: readonly Label[]): void {
        for (const entry of this.layers.get(layerId) ?? []) entry.element.remove();
        const entries = labels.map((label) => {
            if (label.kind === 'pin') return { label, element: this.pinElement(label) };
            const element = document.createElement('div');
            element.className = `flag flag-${label.kind}`;
            const panel = document.createElement('div');
            panel.className = 'flag-panel';
            const title = document.createElement('div');
            title.className = 'flag-title';
            title.textContent = label.title;
            panel.appendChild(title);
            if (label.subtitle !== undefined) {
                const subtitle = document.createElement('div');
                subtitle.className = 'flag-subtitle';
                subtitle.textContent = label.subtitle;
                panel.appendChild(subtitle);
            }
            element.appendChild(panel);
            this.overlay.appendChild(element);
            // the panel is measured in pixels; the pole is set in rem like the rest of the style
            const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            const poleHeight = Math.max(this.style.minPoleHeight, (this.style.poleHeightFactor * panel.offsetHeight) / remPx);
            element.style.setProperty('--pole-height', `${poleHeight.toFixed(3)}rem`);
            return { label, element };
        });
        this.layers.set(layerId, entries);
        this.entries = [...this.layers.values()].flat().sort((a, b) => b.label.priority - a.label.priority);
    }

    /** Hides the pins with these ids, e.g. while their restaurant shows its flag; replaces the previous set. */
    hide(labelIds: ReadonlySet<string>): void {
        this.hidden = labelIds;
    }

    private pinElement(label: Label): HTMLElement {
        const element = document.createElement('div');
        element.className = `pin pin-${label.icon ?? 'restaurant'}`;
        if (label.color !== undefined) element.style.background = `#${label.color.toString(16).padStart(6, '0')}`;
        element.append(createIcon(document, PIN_ICONS[label.icon ?? 'restaurant']));
        this.overlay.appendChild(element);
        return element;
    }

    /** Moves the foot of a shown flag, e.g. the hover flag following the pointer along a line. */
    move(layerId: string, labelId: string, position: Label['position']): void {
        const entry = this.layers.get(layerId)?.find((e) => e.label.id === labelId);
        if (entry) entry.label = { ...entry.label, position };
    }

    /** After every render: places the flags for the current camera. */
    update(camera: PerspectiveCamera, width: number, height: number): void {
        for (const entry of this.entries) {
            const placement =
                this.hidden.has(entry.label.id) && entry.label.kind === 'pin' ? undefined : this.place(entry, camera, width, height);
            if (placement) {
                const { footX, footY, scale, distance } = placement;
                entry.element.style.transform = `translate(${Math.round(footX)}px, ${Math.round(footY)}px) scale(${scale.toFixed(3)})`;
                // nearer flags in front of farther ones
                entry.element.style.zIndex = String(Math.round(this.style.maxDistance - distance));
            }
            entry.element.style.visibility = placement ? 'visible' : 'hidden';
        }
    }

    /** Where the flag stands on the screen; undefined if out of view or too far away. */
    private place(
        { label }: Entry,
        camera: PerspectiveCamera,
        width: number,
        height: number
    ): { footX: number; footY: number; scale: number; distance: number } | undefined {
        const { x, y, z } = label.position;
        const distance = camera.position.distanceTo(this.projected.set(x, y, z));
        if (distance > (label.kind === 'pin' ? this.style.pinMaxDistance : this.style.maxDistance)) return undefined;
        // farther flags are smaller, like objects in the scene, but stay readable
        // the flag of a hovered or selected feature is read up close, so it keeps its size
        const scale = label.kind === 'feature' ? 1 : Math.max(this.style.minScale, Math.min(1, this.style.fullSizeDistance / distance));
        this.projected.project(camera);
        if (this.projected.z > 1 || Math.abs(this.projected.x) > 1.1 || Math.abs(this.projected.y) > 1.1) return undefined;
        const footX = ((this.projected.x + 1) / 2) * width;
        const footY = ((1 - this.projected.y) / 2) * height;
        return { footX, footY, scale, distance };
    }
}
