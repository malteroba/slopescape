import { type PerspectiveCamera, Vector3 } from 'three';
import { createIcon } from '@/adapters/out/dom/icons';
import { PIN_ICONS } from '@/adapters/out/dom/pin-icons';
import type { Label } from '@/domain/feature-info/labels';
import type { LabelStyle } from '@/domain/style/rendering-style';

/** How long a flag or pin takes to fade out (or a hover flag to be lowered) before it is removed; `.label-leaving` in `styles/labels.css`. */
export const LABEL_FADE_MS = 250;

/** A pin standing where a hover or selection flag of its target stands: the flag raises it instead of its own pin. */
function carries(pin: Label, flag: Label): boolean {
    if (pin.kind !== 'pin' || (pin.targetId ?? pin.id) !== flag.id) return false;
    const a = pin.position;
    const b = flag.position;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5;
}

/** Distance between the centres of pins fanned out side by side at full size, in rem (`.pin`: 1.5rem plus its ring and a gap). */
const PIN_SPACING_REM = 1.75;

/** Pins closer than this stand at the same point, e.g. a restaurant and a lift station on one building: they are fanned out. */
const SAME_POINT_M = 2;

const near = (a: Label['position'], b: Label['position']): boolean => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < SAME_POINT_M;

/** Key of a pin for `pinShiftPx`: its target and its point. */
const pinKey = (targetId: string, p: Label['position']): string => `${targetId}@${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;

interface Entry {
    label: Label;
    element: HTMLElement;
    layerId: string;
    /** Styles last written by `update`, so unchanged ones are not written again (each write restyles the element). */
    written?: { transform?: string; zIndex?: string; visible?: boolean };
}

type Placement = { footX: number; footY: number; scale: number; distance: number };

/** The layer of the hover flag: drawn over every other flag and pin. */
export const HOVER_LAYER = 'feature-hover';

/**
 * Flags as DOM elements over the canvas: a pole upright on the screen, standing on the projected foot point, with a
 * translucent, blurred panel (`backdrop-filter`) at its top. Pole and panel are one element, so they stay together;
 * it is scaled around the foot, smaller with the distance.
 * The pole is `poleHeightFactor` times as high as the panel, at least `minPoleHeight` rem. Flags behind the camera,
 * out of view or farther than their own `maxDistance` (else the style's) are hidden; overlapping flags all show, the nearer ones in front (a
 * declutter step made flags flicker while the camera moved).
 * Pins (restaurants) are round icons centred on their point, also up to their own
 * distance; while their restaurant shows its flag, the pin sits at the top of the pole. Pins at the same point (`SAME_POINT_M`) are fanned out side by side, centred on it, ordered
 * by id; a flag raising one of them stands under it.
 */
export class HtmlLabelView {
    private readonly overlay: HTMLElement;
    private readonly layers = new Map<string, Entry[]>();
    private entries: Entry[] = [];
    private readonly projected = new Vector3();
    /** Place of each fanned-out pin in its row, in pin spacings from the centre (e.g. -0.5 and 0.5 for two). */
    private readonly fan = new Map<Entry, number>();
    /** Horizontal shift of each fanned-out pin on the screen at the last update, in pixels, by `pinKey`. */
    private readonly shifts = new Map<string, number>();
    /** The flag raising each raised pin (`raisePins`). */
    private readonly raisedBy = new Map<Entry, Entry>();
    /** The layer whose pins stand out (`focusPins`), and those pins. */
    private focusLayer: string | undefined;
    private focused = new Set<Entry>();
    /** Pixels per rem; read once (`getComputedStyle` in every frame would force a style recalculation), again after a resize. */
    private remPx: number | undefined;

    constructor(
        container: HTMLElement,
        private readonly style: Omit<LabelStyle, 'peakTopFraction' | 'peakDominance' | 'categoryMaxDistances'>
    ) {
        this.overlay = document.createElement('div');
        this.overlay.className = 'label-overlay';
        container.appendChild(this.overlay);
        window.addEventListener('resize', () => (this.remPx = undefined));
    }

    private rootFontPx(): number {
        this.remPx ??= parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        return this.remPx;
    }

    /**
     * Replaces the flags of a layer: the old ones fade out (hover flags are lowered) before they are removed, the new
     * ones fade in (are hoisted). `instant`: no animation, e.g. a hover flag handing over to the selection flag.
     */
    show(layerId: string, labels: readonly Label[], options: { instant?: boolean } = {}): void {
        for (const entry of this.layers.get(layerId) ?? []) {
            if (options.instant) {
                entry.element.remove();
                continue;
            }
            entry.element.classList.add('label-leaving');
            setTimeout(() => entry.element.remove(), LABEL_FADE_MS);
        }
        const entries = labels.map((label) => {
            if (label.kind === 'pin') return { label, element: this.pinElement(label), layerId };
            const element = document.createElement('div');
            element.className = options.instant ? `flag flag-${label.kind} label-instant` : `flag flag-${label.kind}`;
            const panel = document.createElement('div');
            panel.className = 'flag-panel';
            const title = document.createElement('div');
            title.className = 'flag-title';
            if (label.ref !== undefined) {
                const number = document.createElement('span');
                number.className = 'flag-ref';
                number.textContent = label.ref;
                title.append(number, ' ');
            }
            title.append(label.title);
            panel.appendChild(title);
            if (label.subtitle !== undefined) {
                const subtitle = document.createElement('div');
                subtitle.className = 'flag-subtitle';
                subtitle.textContent = label.subtitle;
                panel.appendChild(subtitle);
            }
            element.appendChild(panel);
            // a restaurant with its own pin raises that one instead (raisePins)
            const ownPin = label.kind === 'feature' && this.entries.some((e) => carries(e.label, label));
            if (label.icon !== undefined && !ownPin) {
                // a pin on the pole beside the title, like the raised pin of a restaurant; a hover or selection flag
                // brings it up as it is hoisted
                const pin = document.createElement('div');
                pin.className = `pin flag-pin pin-${label.icon}`;
                if (label.color !== undefined) pin.style.background = `#${label.color.toString(16).padStart(6, '0')}`;
                pin.append(createIcon(document, PIN_ICONS[label.icon]));
                element.appendChild(pin);
                element.classList.add('flag-pinned');
            }
            this.overlay.appendChild(element);
            // the panel is measured in pixels; the pole is set in rem like the rest of the style
            const remPx = this.rootFontPx();
            const poleHeight = Math.max(this.style.minPoleHeight, (this.style.poleHeightFactor * panel.offsetHeight) / remPx);
            element.style.setProperty('--pole-height', `${poleHeight.toFixed(3)}rem`);
            return { label, element, layerId };
        });
        this.layers.set(layerId, entries);
        this.entries = [...this.layers.values()].flat().sort((a, b) => b.label.priority - a.label.priority);
        this.applyFocus();
        this.raisePins();
        this.fanOut();
        this.hideTwins();
    }

    /** A peak or place found by the search shows its flag in the selection's layer; the one of its own layer gives way (FR-SEARCH-023). */
    private hideTwins(): void {
        const selected = new Set(this.entries.filter((e) => e.label.kind === 'feature').map((e) => e.label.id));
        for (const { label, element } of this.entries) {
            if (label.kind === 'peak' || label.kind === 'place') element.classList.toggle('flag-hidden', selected.has(label.id));
        }
    }

    /**
     * Makes the pins of a layer stand out (e.g. the stops of a bus line, FR-FEAT-020): shown up to `maxDistance` like
     * flags, in front; the other pins are muted, and those of the same targets (the same stop's pin of another layer)
     * hidden. `undefined` ends it.
     */
    focusPins(layerId: string | undefined): void {
        this.focusLayer = layerId;
        this.applyFocus();
        this.raisePins();
        this.fanOut();
    }

    private applyFocus(): void {
        const focused = (this.focusLayer !== undefined ? this.layers.get(this.focusLayer) : undefined) ?? [];
        this.focused = new Set(focused.filter((e) => e.label.kind === 'pin'));
        const targets = new Set([...this.focused].map((e) => e.label.targetId ?? e.label.id));
        for (const entry of this.entries) {
            if (entry.label.kind !== 'pin') continue;
            const own = this.focused.has(entry);
            const twin = !own && targets.has(entry.label.targetId ?? entry.label.id);
            entry.element.classList.toggle('pin-focus', own);
            entry.element.classList.toggle('pin-hidden', twin);
            entry.element.classList.toggle('pin-muted', this.focused.size > 0 && !own && !twin);
        }
    }

    /** Pins taking part in raising and fanning out: not those hidden by `focusPins`. */
    private get shownPins(): Entry[] {
        return this.entries.filter((e) => e.label.kind === 'pin' && !e.element.classList.contains('pin-hidden'));
    }

    /** Groups the shown pins standing at the same point and gives each its place in a row. */
    private fanOut(): void {
        this.fan.clear();
        const pins = this.shownPins.sort((a, b) => (a.label.id < b.label.id ? -1 : a.label.id > b.label.id ? 1 : 0));
        const groups: Entry[][] = [];
        for (const pin of pins) {
            const group = groups.find((g) => near(g[0]!.label.position, pin.label.position));
            if (group) group.push(pin);
            else groups.push([pin]);
        }
        for (const group of groups) {
            if (group.length > 1) group.forEach((entry, i) => this.fan.set(entry, i - (group.length - 1) / 2));
        }
    }

    /** How far a pin of `targetId` at `position` is shifted to the side on the screen, in pixels (0 if it stands alone): for picking. */
    pinShiftPx(targetId: string, position: Label['position']): number {
        return this.shifts.get(pinKey(targetId, position)) ?? 0;
    }

    /**
     * A pin under the hover or selection flag of its target (a restaurant's, a lift station's: `carries`) rides to the top of the flag's pole (CSS
     * transition of `translate`, apart from the `transform` set every frame) and back down when the flag goes.
     */
    private raisePins(): void {
        const flags = this.entries.filter((e) => e.label.kind === 'feature');
        this.raisedBy.clear();
        for (const pin of this.shownPins) {
            const { label, element } = pin;
            const flagEntry = flags.find((f) => carries(label, f.label));
            if (flagEntry) this.raisedBy.set(pin, flagEntry);
            const flag = flagEntry?.element;
            element.classList.toggle('pin-raised', flag !== undefined);
            if (flag) {
                element.style.setProperty('--raise', flag.style.getPropertyValue('--pole-height'));
                flag.classList.add('flag-pinned');
            }
        }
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
        const spacingPx = PIN_SPACING_REM * this.rootFontPx();
        this.shifts.clear();
        const placements = new Map<Entry, Placement | undefined>();
        const placementOf = (entry: Entry): Placement | undefined => {
            if (!placements.has(entry)) placements.set(entry, this.place(entry, camera, width, height));
            return placements.get(entry);
        };
        const pinShifts = new Map<Entry, number>();
        for (const entry of this.entries) {
            const place = this.fan.get(entry);
            if (place === undefined) continue;
            const placement = placementOf(entry);
            if (!placement) continue;
            const shift = place * spacingPx * placement.scale;
            pinShifts.set(entry, shift);
            this.shifts.set(pinKey(entry.label.targetId ?? entry.label.id, entry.label.position), shift);
        }
        for (const entry of this.entries) {
            const placement = placementOf(entry);
            const written = (entry.written ??= {});
            if (placement) {
                const { footY, scale, distance } = placement;
                // a fanned-out pin to its side; a flag raising one stands under it
                const shift =
                    entry.label.kind === 'pin'
                        ? (pinShifts.get(entry) ?? 0)
                        : entry.label.kind === 'feature'
                          ? ([...pinShifts].find(([pin]) => carries(pin.label, entry.label))?.[1] ?? 0)
                          : 0;
                const footX = placement.footX + shift;
                const transform = `translate(${Math.round(footX)}px, ${Math.round(footY)}px) scale(${scale.toFixed(3)})`;
                if (written.transform !== transform) {
                    entry.element.style.transform = transform;
                    written.transform = transform;
                }
                const zIndex = String(this.zIndexOf(entry, distance));
                if (written.zIndex !== zIndex) {
                    entry.element.style.zIndex = zIndex;
                    written.zIndex = zIndex;
                }
            }
            const visible = placement !== undefined;
            if (written.visible !== visible) {
                entry.element.style.visibility = visible ? 'visible' : 'hidden';
                written.visible = visible;
            }
        }
    }

    /**
     * Stacking order: nearer labels in front of farther ones within a tier; tiers from the back: other flags and pins,
     * focused pins (`focusPins`), flags of features (the selection), the hover flag; a raised pin just in front of its flag.
     */
    private zIndexOf(entry: Entry, distance: number): number {
        const base = Math.round(this.style.maxDistance - Math.min(distance, this.style.maxDistance));
        const tier = this.style.maxDistance + 2;
        const flag = this.raisedBy.get(entry);
        if (flag) return this.zIndexOf(flag, distance) + 1;
        if (entry.layerId === HOVER_LAYER) return 3 * tier + base;
        if (entry.label.kind === 'feature') return 2 * tier + base;
        if (this.focused.has(entry)) return tier + base;
        return base;
    }

    /** Where the flag stands on the screen; undefined if out of view or too far away. */
    private place(entry: Entry, camera: PerspectiveCamera, width: number, height: number): Placement | undefined {
        const { label } = entry;
        const { x, y, z } = label.position;
        const distance = camera.position.distanceTo(this.projected.set(x, y, z));
        // a focused pin (a stop of the shown bus line) shows as far as the flags of features
        const ownDistance = this.focused.has(entry) ? undefined : label.maxDistance;
        if (distance > (ownDistance ?? this.style.maxDistance)) return undefined;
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
