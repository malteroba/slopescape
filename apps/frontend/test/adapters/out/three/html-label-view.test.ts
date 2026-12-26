// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { HOVER_LAYER, HtmlLabelView, LABEL_FADE_MS } from '@/adapters/out/three/html-label-view';
import type { Label } from '@/domain/feature-info/labels';

const style = {
    poleHeightFactor: 2.5,
    minPoleHeight: 4,
    fullSizeDistance: 2500,
    minScale: 0.45,
    maxDistance: 25_000,
};

/** Camera at the origin looking north (−z), 800 × 600 px. */
function camera(): PerspectiveCamera {
    const result = new PerspectiveCamera(60, 800 / 600, 1, 100_000);
    result.position.set(0, 0, 0);
    result.lookAt(0, 0, -1);
    result.updateMatrixWorld();
    return result;
}

const label = (id: string, z: number, subtitle?: string): Label => ({
    id,
    kind: 'peak',
    position: { x: 0, y: 0, z },
    title: id,
    ...(subtitle !== undefined && { subtitle }),
    priority: 0,
});

function setup(labels: Label[]): { flags: Map<string, HTMLElement> } {
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const view = new HtmlLabelView(container, style);
    view.show('labels', labels);
    view.update(camera(), 800, 600);
    const flags = new Map<string, HTMLElement>();
    for (const flag of container.querySelectorAll<HTMLElement>('.flag')) flags.set(flag.textContent ?? '', flag);
    return { flags };
}

describe('HtmlLabelView', () => {
    it('builds a pole with a panel holding title and subtitle', () => {
        const { flags } = setup([label('Valluga', -1000, '2809 m')]);
        const flag = flags.get('Valluga2809 m')!;

        expect(flag.className).toBe('flag flag-peak');
        expect(flag.querySelector('.flag-title')!.textContent).toBe('Valluga');
        expect(flag.querySelector('.flag-subtitle')!.textContent).toBe('2809 m');
        // the panel has no layout in the test DOM, so the pole gets its minimum height
        expect(flag.style.getPropertyValue('--pole-height')).toBe('4.000rem');
    });

    it('stands the flag on its projected foot, full size when near and smaller when far', () => {
        const { flags } = setup([label('Near', -1000), label('Far', -10_000)]);

        expect(flags.get('Near')!.style.transform).toBe('translate(400px, 300px) scale(1.000)');
        expect(flags.get('Far')!.style.transform).toBe('translate(400px, 300px) scale(0.450)');
        expect(Number(flags.get('Near')!.style.zIndex)).toBeGreaterThan(Number(flags.get('Far')!.style.zIndex));
        expect(flags.get('Near')!.style.visibility).toBe('visible');
    });

    it('hides flags behind the camera and beyond the maximum distance', () => {
        const { flags } = setup([label('Behind', 1000), label('Too far', -30_000)]);

        expect(flags.get('Behind')!.style.visibility).toBe('hidden');
        expect(flags.get('Too far')!.style.visibility).toBe('hidden');
    });

    it('keeps the full size for flags of hovered or selected features (FR-FEAT-008)', () => {
        const { flags } = setup([{ ...label('Lift', -10_000), kind: 'feature' }]);

        expect(flags.get('Lift')!.style.transform).toBe('translate(400px, 300px) scale(1.000)');
    });

    it('moves the foot of a shown flag', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        view.show('hover', [label('Lift', -1000)]);

        view.move('hover', 'Lift', { x: 200, y: 0, z: -1000 });
        view.update(camera(), 800, 600);

        const flag = container.querySelector<HTMLElement>('.flag')!;
        expect(flag.style.transform).not.toBe('translate(400px, 300px) scale(1.000)');
        expect(flag.style.visibility).toBe('visible');
    });

    it('replaces the flags of a layer when it is shown again, fading the old ones out first', () => {
        vi.useFakeTimers();
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);

        view.show('labels', [label('A', -1000), label('B', -1000)]);
        view.show('labels', [label('C', -1000)]);

        expect([...container.querySelectorAll('.flag:not(.label-leaving)')].map((flag) => flag.textContent)).toEqual(['C']);
        expect(container.querySelectorAll('.flag.label-leaving')).toHaveLength(2);
        vi.advanceTimersByTime(LABEL_FADE_MS);
        expect([...container.querySelectorAll('.flag')].map((flag) => flag.textContent)).toEqual(['C']);
        vi.useRealTimers();
    });

    it('draws a pin as a round icon in its colour, only up to its own distance (FR-FEAT-008)', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const pin = (id: string, z: number): Label => ({
            id,
            kind: 'pin',
            icon: 'hut',
            color: 0xa0522d,
            position: { x: 0, y: 0, z },
            title: id,
            priority: 0,
            maxDistance: 3000,
        });
        view.show('restaurants', [pin('near', -1000), pin('far', -5000)]);
        view.update(camera(), 800, 600);

        const [near, far] = [...container.querySelectorAll<HTMLElement>('.pin')];
        expect(near!.className).toBe('pin pin-hut');
        expect(near!.querySelector('svg')).not.toBeNull();
        expect(near!.textContent).toBe('');
        expect(near!.style.background).toContain('#a0522d');
        expect(near!.style.visibility).toBe('visible');
        expect(far!.style.visibility).toBe('hidden');
    });

    it('shows a flag up to the distance of its category', () => {
        const { flags } = setup([
            { ...label('Near', -9000), maxDistance: 10_000 },
            { ...label('Far', -11_000), maxDistance: 10_000 },
        ]);

        expect(flags.get('Near')!.style.visibility).toBe('visible');
        expect(flags.get('Far')!.style.visibility).toBe('hidden');
    });

    it('makes the pins of a focused layer stand out, mutes the others and hides their twins (FR-FEAT-020)', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const pin = (id: string, z: number, targetId = id): Label => ({
            id,
            targetId,
            kind: 'pin',
            icon: 'bus',
            position: { x: 0, y: 0, z },
            title: id,
            priority: 0,
        });
        view.show('transport', [pin('stop-a', -1000), pin('stop-b', -1500), pin('hut', -1200)]);
        view.show('bus-line', [pin('line:stop-a', -1000, 'stop-a'), pin('line:far', -5000, 'far')]);
        view.focusPins('bus-line');
        view.update(camera(), 800, 600);
        const [a, b, hut, lineA, far] = [...container.querySelectorAll<HTMLElement>('.pin')] as [
            HTMLElement,
            HTMLElement,
            HTMLElement,
            HTMLElement,
            HTMLElement,
        ];

        expect(a.classList.contains('pin-hidden')).toBe(true);
        expect([b, hut].map((e) => e.classList.contains('pin-muted'))).toEqual([true, true]);
        expect([lineA, far].map((e) => e.classList.contains('pin-focus'))).toEqual([true, true]);
        // beyond the pin distance, like a flag
        expect(far.style.visibility).toBe('visible');
        expect(Number(lineA.style.zIndex)).toBeGreaterThan(Number(b.style.zIndex));

        view.focusPins(undefined);
        expect(container.querySelectorAll('.pin-muted, .pin-hidden, .pin-focus')).toHaveLength(0);
    });

    it('draws the hover flag over every other flag and pin, its raised pin just over it', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const at = (z: number): Label['position'] => ({ x: 0, y: 0, z });
        view.show('labels', [{ id: 'near peak', kind: 'peak', position: at(-500), title: 'Near', priority: 0 }]);
        view.show('bus-line', [{ id: 'p', kind: 'pin', icon: 'bus', position: at(-600), title: '', priority: 0 }]);
        view.show('feature-selection', [{ id: 's', kind: 'feature', position: at(-700), title: 'Selected', priority: Infinity }]);
        view.show('restaurants', [{ id: 'far', kind: 'pin', icon: 'restaurant', position: at(-2000), title: '', priority: 0 }]);
        view.show(HOVER_LAYER, [{ id: 'far', kind: 'feature', position: at(-2000), title: 'Far hut', priority: Infinity }]);
        view.focusPins('bus-line');
        view.update(camera(), 800, 600);
        const z = (text: string): number =>
            Number([...container.querySelectorAll<HTMLElement>('.flag')].find((e) => e.textContent === text)!.style.zIndex);
        const [focused, raised] = [...container.querySelectorAll<HTMLElement>('.pin:not(.flag-pin)')].map((e) =>
            Number(e.style.zIndex)
        ) as [number, number];

        expect(z('Far hut')).toBeGreaterThan(z('Selected'));
        expect(z('Selected')).toBeGreaterThan(focused);
        expect(focused).toBeGreaterThan(z('Near'));
        expect(raised).toBe(z('Far hut') + 1);
    });

    it('raises the pin of a restaurant to the top of the pole while its flag shows (FR-FEAT-008)', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const position = { x: 0, y: 0, z: -1000 };
        view.show('restaurants', [{ id: 'r', kind: 'pin', icon: 'restaurant', position, title: 'Uga Alp', priority: 0 }]);
        const pin = container.querySelector<HTMLElement>('.pin')!;

        view.show('feature-hover', [{ id: 'r', kind: 'feature', position, title: 'Uga Alp', priority: Infinity }]);
        const flag = container.querySelector<HTMLElement>('.flag')!;
        expect(pin.classList.contains('pin-raised')).toBe(true);
        expect(pin.style.getPropertyValue('--raise')).toBe(flag.style.getPropertyValue('--pole-height'));
        expect(flag.classList.contains('flag-pinned')).toBe(true);

        view.show('feature-hover', []);
        expect(pin.classList.contains('pin-raised')).toBe(false);
    });

    it('replaces a hover flag at once when asked, without animation (hover handing over to the selection)', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        view.show('hover', [{ ...label('Lift', -1000), kind: 'feature' }]);

        view.show('hover', [], { instant: true });
        view.show('selection', [{ ...label('Lift', -1000), kind: 'feature' }], { instant: true });

        const flags = [...container.querySelectorAll<HTMLElement>('.flag')];
        expect(flags).toHaveLength(1);
        expect(flags[0]!.classList.contains('label-instant')).toBe(true);
    });

    it('puts the number of a run before its name', () => {
        const { flags } = setup([{ ...label('Uga', -1000), ref: '2' }]);

        expect(flags.get('2 Uga')!.querySelector('.flag-ref')!.textContent).toBe('2');
    });

    it('puts the icon of a peak or place flag as a pin on its pole', () => {
        const { flags } = setup([{ ...label('Valluga', -1000, '2809 m'), icon: 'peak' }]);

        const flag = flags.get('Valluga2809 m')!;
        expect(flag.classList.contains('flag-pinned')).toBe(true);
        expect(flag.querySelector('.pin.flag-pin.pin-peak svg')).not.toBeNull();
    });

    it('puts the pin of a lift or run on its hover flag, in its colour; a restaurant with a pin of its own raises that one', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const position = { x: 0, y: 0, z: -1000 };
        view.show('restaurants', [{ id: 'r', kind: 'pin', icon: 'restaurant', position, title: 'Uga Alp', priority: 0 }]);

        view.show('feature-hover', [
            { id: 'l', kind: 'feature', icon: 'lift', color: 0x222222, position, title: 'Uga', priority: Infinity },
            { id: 'r', kind: 'feature', icon: 'restaurant', position, title: 'Uga Alp', priority: Infinity },
        ]);

        const [lift, restaurant] = [...container.querySelectorAll<HTMLElement>('.flag')];
        expect(lift!.querySelector<HTMLElement>('.flag-pin.pin-lift')!.style.background).toContain('#222222');
        expect(restaurant!.querySelector('.flag-pin')).toBeNull();
        expect(container.querySelector('.pin.pin-raised')).not.toBeNull();
    });

    it('raises the station pin a lift flag stands on, else the flag brings its own pin', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        const station = { x: 0, y: 0, z: -1000 };
        view.show('lifts', [{ id: 'l:top', targetId: 'l', kind: 'pin', icon: 'lift', position: station, title: 'Uga', priority: 0 }]);
        const pin = container.querySelector<HTMLElement>('.pin')!;

        view.show('feature-hover', [{ id: 'l', kind: 'feature', icon: 'lift', position: station, title: 'Uga', priority: Infinity }]);
        expect(pin.classList.contains('pin-raised')).toBe(true);
        expect(container.querySelector('.flag .flag-pin')).toBeNull();

        const beside = { x: 50, y: 0, z: -1000 };
        view.show('feature-hover', [{ id: 'l', kind: 'feature', icon: 'lift', position: beside, title: 'Uga', priority: Infinity }], {
            instant: true,
        });
        expect(pin.classList.contains('pin-raised')).toBe(false);
        expect(container.querySelector('.flag .flag-pin')).not.toBeNull();
    });

    it('fans out pins at the same point side by side, and stands a flag raising one under it', () => {
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        const view = new HtmlLabelView(container, style);
        const point = { x: 0, y: 0, z: -1000 };
        view.show('restaurants', [{ id: 'r', kind: 'pin', icon: 'restaurant', position: point, title: 'Hut', priority: 0 }]);
        view.show('lifts', [
            { id: 'l:top', targetId: 'l', kind: 'pin', icon: 'lift', position: { ...point, x: 0.5 }, title: 'Uga', priority: 0 },
        ]);
        view.show('feature-hover', [{ id: 'r', kind: 'feature', icon: 'restaurant', position: point, title: 'Hut', priority: Infinity }]);
        view.update(camera(), 800, 600);

        const [lift, restaurant] = [...container.querySelectorAll<HTMLElement>('.pin:not(.flag-pin)')].sort((x, y) =>
            x.classList.contains('pin-lift') ? -1 : y.classList.contains('pin-lift') ? 1 : 0
        );
        const x = (element: HTMLElement): number => Number(/translate\((-?[\d.]+)px/.exec(element.style.transform)![1]);
        // ordered by id: "l:top" left of "r", 1.75rem (28 px) apart, centred on the point
        expect(x(lift!)).toBe(386);
        expect(x(restaurant!)).toBe(414);
        expect(x(container.querySelector<HTMLElement>('.flag-feature')!)).toBe(414);
        expect(view.pinShiftPx('r', point)).toBe(14);
        expect(view.pinShiftPx('l', { ...point, x: 0.5 })).toBe(-14);
    });

    it('reads the root font size once and leaves unchanged styles alone while the camera stays', () => {
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        const view = new HtmlLabelView(container, style);
        view.show('labels', [label('Near', -1000)]);
        const computedStyle = vi.spyOn(window, 'getComputedStyle');
        view.update(camera(), 800, 600);
        const flag = container.querySelector<HTMLElement>('.flag')!;
        // a marker that a write of the same transform would overwrite
        flag.style.transform = 'none';

        view.update(camera(), 800, 600);
        view.update(camera(), 800, 600);

        expect(computedStyle).not.toHaveBeenCalled();
        expect(flag.style.transform).toBe('none');
        computedStyle.mockRestore();
    });

    it('writes the new place when the camera moves', () => {
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        const view = new HtmlLabelView(container, style);
        view.show('labels', [label('Near', -1000)]);
        view.update(camera(), 800, 600);
        const moved = camera();
        // ten times farther: the same foot point, a smaller flag
        moved.position.set(0, 0, 9000);
        moved.updateMatrixWorld();

        view.update(moved, 800, 600);

        expect(container.querySelector<HTMLElement>('.flag')!.style.transform).toBe('translate(400px, 300px) scale(0.450)');
        // past the flag: it is behind the camera
        moved.position.set(0, 0, -1500);
        moved.updateMatrixWorld();
        view.update(moved, 800, 600);
        expect(container.querySelector<HTMLElement>('.flag')!.style.visibility).toBe('hidden');
    });

    it('hides the flag of a peak while the search shows it as the selection (FR-SEARCH-023)', () => {
        const container = document.createElement('div');
        const view = new HtmlLabelView(container, style);
        view.show('labels', [label('Valluga', -1000), label('Schindler', -1200)]);
        const hidden = (): string[] => Array.from(container.querySelectorAll('.flag-hidden'), (flag) => flag.textContent ?? '');

        view.show('feature-selection', [{ ...label('Valluga', -1000), kind: 'feature' }]);
        expect(hidden()).toEqual(['Valluga']);

        view.show('feature-selection', []);
        expect(hidden()).toEqual([]);
    });
});
