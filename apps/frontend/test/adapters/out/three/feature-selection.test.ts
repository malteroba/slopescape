// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { CameraRig } from '@/adapters/out/three/camera-rig';
import { FeatureSelection } from '@/adapters/out/three/feature-selection';
import { HtmlLabelView } from '@/adapters/out/three/html-label-view';
import type { Label } from '@/domain/feature-info/labels';
import { layerGeometry } from '@/domain/layers/layer-geometry';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { flatTerrain, liftTarget, sizedElement } from './three-fixtures';

const LIFT = liftTarget('lift', [
    { x: -500, y: 1000, z: 0 },
    { x: 500, y: 1000, z: 0 },
]);
const STOP = liftTarget('stop', [], {
    flagAnchor: { x: 0, y: 1000, z: 600 },
    busLines: [
        {
            id: '850',
            lines: [
                [
                    { x: 0, y: 1000, z: 600 },
                    { x: 300, y: 1000, z: 600 },
                ],
            ],
            stops: [
                { targetId: 'stop', position: { x: 0, y: 1000, z: 600 } },
                { targetId: 'next', position: { x: 300, y: 1000, z: 600 } },
            ],
        },
    ],
    pickPins: [{ position: { x: 0, y: 1000, z: 600 } }],
});
const NEXT = liftTarget('next', []);

/** The lift crosses the middle of the canvas (400, 300); a halo and a core line are in the scene per highlight. */
function setup(): { selection: FeatureSelection; scene: Scene; canvas: HTMLElement; container: HTMLElement; at: (z: number) => number } {
    const canvas = sizedElement();
    const container = sizedElement();
    const scene = new Scene();
    const terrain = flatTerrain();
    const rig = new CameraRig(canvas, {
        reducedMotion: () => true,
        centreIn: () => undefined,
        onChange: () => undefined,
        onClick: () => undefined,
    });
    rig.resize(800, 600);
    rig.setTerrain(terrain);
    rig.setView({ cameraPosition: { x: 0, y: 3000, z: 2000 }, target: { x: 0, y: 1000, z: 0 } });
    rig.camera.updateMatrixWorld();
    const selection = new FeatureSelection({
        canvas,
        scene,
        container,
        rig,
        labels: new HtmlLabelView(container, DEFAULT_RENDERING_STYLE.labels),
        terrain: () => terrain,
        reducedMotion: () => true,
        render: () => undefined,
    });
    selection.setLayer('lifts', layerGeometry({ targets: [LIFT] }));
    selection.setLayer('transport', layerGeometry({ targets: [STOP, NEXT] }));
    /** Canvas row of the ground at `z` metres south of the origin, on the vertical middle line. */
    const at = (z: number): number => 300 - 300 * rig.camera.position.clone().set(0, 1000, z).project(rig.camera).y;
    return { selection, scene, canvas, container, at };
}

const hoverAt = (canvas: HTMLElement, clientX: number, clientY: number): boolean =>
    canvas.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', buttons: 0, clientX, clientY }));

describe('FeatureSelection (FR-FEAT-008)', () => {
    it.each([
        { ref: '2', title: 'Uga', shown: '2 Uga' },
        { ref: undefined, title: 'Run 10', shown: 'Run 10' },
    ])('shows a run on its flag as $shown', ({ ref, title, shown }) => {
        const { selection, container } = setup();
        const info = { ...LIFT.info, kind: 'run' as const, title, ...(ref !== undefined && { ref }) };
        selection.setLayer('lifts', layerGeometry({ targets: [{ ...LIFT, info }] }));

        selection.select(400, 300, false);

        expect(container.querySelector('.flag-title')!.textContent).toBe(shown);
    });

    it('highlights a clicked lift and reports it', () => {
        const { selection, scene } = setup();
        const listener = vi.fn();
        selection.onSelect(listener);

        selection.select(400, 300, false);

        expect(listener).toHaveBeenCalledExactlyOnceWith(LIFT.info, undefined);
        expect(selection.flag!.x).toBeCloseTo(0, 0);
        expect(scene.children).toHaveLength(2);
    });

    it('clears the selection with a click beside everything, and reports nothing when there was none', () => {
        const { selection, scene } = setup();
        const listener = vi.fn();
        selection.onSelect(listener);

        selection.select(400, 100, false);
        expect(listener).not.toHaveBeenCalled();

        selection.select(400, 300, false);
        selection.select(400, 100, false);
        expect(listener).toHaveBeenLastCalledWith(undefined, undefined);
        expect(selection.flag).toBeUndefined();
        expect(scene.children).toHaveLength(0);
    });

    it('highlights the lift under the mouse once per frame and hands it over to the selection', () => {
        const { selection, scene, canvas } = setup();

        hoverAt(canvas, 400, 300);
        expect(scene.children).toHaveLength(0);
        selection.update(0);
        expect(scene.children).toHaveLength(2);
        expect(canvas.style.cursor).toBe('pointer');

        // the hover highlight gives way to that of the selection
        selection.select(400, 300, false);
        expect(scene.children).toHaveLength(2);

        hoverAt(canvas, 400, 100);
        selection.update(16);
        expect(canvas.style.cursor).toBe('');
        expect(scene.children).toHaveLength(2);
    });

    it('ends the selection when its layer is removed, but not with another layer', () => {
        const { selection, scene } = setup();
        const listener = vi.fn();
        selection.onSelect(listener);
        selection.select(400, 300, false);

        selection.removeLayer('transport');
        expect(selection.flag).toBeDefined();

        selection.removeLayer('lifts');
        expect(listener).toHaveBeenLastCalledWith(undefined);
        expect(selection.flag).toBeUndefined();
        expect(scene.children).toHaveLength(0);
    });

    it('shows a bus line of the selected stop and selects another stop of it (FR-FEAT-020)', () => {
        const { selection, scene, at } = setup();
        selection.select(400, at(600), false);
        expect(selection.flag).toEqual(STOP.flagAnchor);
        const withoutLine = scene.children.length;

        selection.highlightBusLine('850');
        expect(scene.children).toHaveLength(withoutLine + 2);
        selection.highlightBusLine(undefined);
        expect(scene.children).toHaveLength(withoutLine);

        expect(selection.selectBusStop('unknown', '850')).toBeUndefined();
        expect(selection.selectBusStop('next', '850')).toBe(NEXT.info);
        expect(selection.flag).toEqual({ x: 300, y: 1000, z: 600 });
    });

    describe('results of the search (FR-SEARCH-023)', () => {
        const HIDDEN = liftTarget('restaurant', [
            { x: 1000, y: 1000, z: 0 },
            { x: 1015, y: 1000, z: 0 },
        ]);
        const PEAK: Label = {
            id: 'peak',
            kind: 'peak',
            icon: 'peak',
            title: 'Valluga',
            position: { x: 100, y: 1000, z: 0 },
            maxDistance: 1,
            priority: 2809,
        };
        const flags = (container: HTMLElement): string[] =>
            Array.from(container.querySelectorAll('.flag-feature:not(.label-leaving) .flag-title'), (title) => title.textContent ?? '');

        it('selects one that no layer shows, with highlight, flag and pin, without reporting it', () => {
            const { selection, scene, container } = setup();
            const listener = vi.fn();
            selection.onSelect(listener);

            selection.selectFound({ kind: 'feature', target: HIDDEN, point: { x: 1000, y: 1000, z: 0 } }, [HIDDEN]);

            expect(scene.children).toHaveLength(2);
            expect(flags(container)).toEqual(['restaurant']);
            expect(container.querySelector('.flag-pin')).not.toBeNull();
            expect(selection.flag).toEqual({ x: 1000, y: 1000, z: 0 });
            expect(listener).not.toHaveBeenCalled();

            // it does not depend on a layer, but on the terrain
            selection.removeLayer('lifts');
            expect(selection.flag).toBeDefined();
            selection.reset();
            expect(selection.flag).toBeUndefined();
            expect(listener).toHaveBeenLastCalledWith(undefined);
        });

        it('knows the same lift under the mouse, although it was built anew for the search', () => {
            const { selection, scene, canvas } = setup();
            const copy = structuredClone(LIFT);
            selection.selectFound({ kind: 'feature', target: copy, point: { x: 0, y: 1000, z: 0 } }, [copy]);
            selection.update(0);

            hoverAt(canvas, 400, 300);
            selection.update(16);

            expect(scene.children).toHaveLength(2);
        });

        it('leads to the hidden stops of a bus line', () => {
            const { selection } = setup();
            selection.removeLayer('transport');
            selection.selectFound({ kind: 'feature', target: STOP, point: STOP.flagAnchor! }, [STOP, NEXT]);

            expect(selection.selectBusStop('next', '850')).toBe(NEXT.info);
        });

        it('shows a flag for a peak, instead of the selection, until a click beside it', () => {
            const { selection, scene, container } = setup();
            const listener = vi.fn();
            selection.onSelect(listener);
            selection.select(400, 300, false);

            selection.selectFound({ kind: 'landmark', label: PEAK }, []);
            expect(scene.children).toHaveLength(0);
            expect(flags(container)).toEqual(['Valluga']);
            expect(selection.flag).toEqual(PEAK.position);

            selection.select(400, 100, false);
            expect(flags(container)).toEqual([]);
            expect(listener).toHaveBeenLastCalledWith(undefined, undefined);
        });
    });
});
