// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraRig, type CameraRigOptions } from '@/adapters/out/three/camera-rig';
import type { ViewState } from '@/domain/view/view-state';
import { flatTerrain, sizedElement } from './three-fixtures';

const VIEW: ViewState = { cameraPosition: { x: 0, y: 3000, z: 2000 }, target: { x: 0, y: 1000, z: 0 } };
const CENTRE = { left: 0, top: 0, right: 800, bottom: 600 };

function setup(options: Partial<CameraRigOptions> = {}): { rig: CameraRig; element: HTMLElement } {
    const element = sizedElement();
    const rig = new CameraRig(element, {
        reducedMotion: () => false,
        centreIn: () => undefined,
        onChange: () => undefined,
        onClick: () => undefined,
        ...options,
    });
    rig.resize(800, 600);
    rig.setTerrain(flatTerrain());
    rig.setView(VIEW);
    rig.camera.updateMatrixWorld();
    return { rig, element };
}

const press = (type: string, code: string): boolean => window.dispatchEvent(new KeyboardEvent(type, { code }));

const mouse = (element: HTMLElement, type: string, clientX: number, clientY: number): boolean =>
    element.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', button: 0, clientX, clientY }));

describe('CameraRig', () => {
    afterEach(() => window.dispatchEvent(new Event('blur')));

    it('shows the view it was given and stays there', () => {
        const { rig } = setup();

        expect(rig.advance(0.1, undefined)).toBe(false);
        expect(rig.view.cameraPosition.y).toBeCloseTo(3000);
        expect(rig.view.cameraPosition.z).toBeCloseTo(2000);
        expect(rig.view.target).toEqual(VIEW.target);
    });

    it('flies north while the forward key is pressed (FR-CAM-005)', () => {
        const { rig } = setup();

        press('keydown', 'KeyW');
        const moved = rig.advance(0.1, undefined);
        press('keyup', 'KeyW');

        expect(moved).toBe(true);
        expect(rig.view.target.z).toBeLessThan(0);
        expect(rig.advance(0.1, undefined)).toBe(false);
    });

    it('keeps the camera above the ground and the target on the terrain (FR-CAM-008)', () => {
        const { rig } = setup();

        rig.setView({ cameraPosition: { x: 0, y: 900, z: 500 }, target: { x: 0, y: 1000, z: 0 } });
        rig.constrain();
        expect(rig.view.cameraPosition.y).toBeGreaterThanOrEqual(1030);

        rig.setView({ cameraPosition: { x: 90_000, y: 3000, z: 0 }, target: { x: 89_000, y: 1000, z: 0 } });
        rig.constrain();
        expect(rig.view.target.x).toBeCloseTo(flatTerrain().bounds.max.x);
    });

    it('holds the ground under the pointer while dragging (FR-CAM-003)', () => {
        const { rig, element } = setup();
        const groundAt = (x: number, y: number): { x: number; z: number } => {
            const { origin, direction } = rig.pointerRay(x, y);
            const t = (1000 - origin.y) / direction.y;
            return { x: origin.x + t * direction.x, z: origin.z + t * direction.z };
        };
        const grabbed = groundAt(400, 300);

        mouse(element, 'pointerdown', 400, 300);
        mouse(element, 'pointermove', 460, 340);

        expect(groundAt(460, 340).x).toBeCloseTo(grabbed.x, 0);
        expect(groundAt(460, 340).z).toBeCloseTo(grabbed.z, 0);
        expect(rig.advance(0.01, undefined)).toBe(true);
    });

    it('passes on a click, but not a drag', () => {
        const onClick = vi.fn();
        const { element } = setup({ onClick });

        mouse(element, 'pointerdown', 400, 300);
        mouse(element, 'pointermove', 460, 340);
        mouse(element, 'pointerup', 460, 340);
        expect(onClick).not.toHaveBeenCalled();

        mouse(element, 'pointerdown', 400, 300);
        mouse(element, 'pointerup', 400, 300);
        expect(onClick).toHaveBeenCalledExactlyOnceWith(400, 300, false);
    });

    it('moves a flag to the centre step by step, at once with reduced motion (FR-CAM-009)', () => {
        const flag = { x: 500, y: 1000, z: 0 };
        const steps = (reduced: boolean): number => {
            const { rig } = setup({ centreIn: () => CENTRE, reducedMotion: () => reduced });
            rig.startCentring();
            let count = 0;
            while (rig.advance(0.05, flag) && count < 100) count++;
            expect(rig.view.target.x).toBeCloseTo(500, -1);
            return count;
        };

        expect(steps(true)).toBe(1);
        expect(steps(false)).toBeGreaterThan(5);
    });

    it('does not centre where no area is given, or once it was stopped', () => {
        const flag = { x: 500, y: 1000, z: 0 };
        const { rig } = setup();
        rig.startCentring();
        expect(rig.advance(0.05, flag)).toBe(false);

        const stopped = setup({ centreIn: () => CENTRE }).rig;
        stopped.startCentring();
        stopped.stopCentring();
        expect(stopped.advance(0.05, flag)).toBe(false);
    });

    it('flies to a place found by the search from the same side, then stays (FR-SEARCH-023)', () => {
        const { rig } = setup();
        const place = { x: 1500, y: 1000, z: -1000 };

        rig.flyTo(place, 0);
        rig.advance(0.5, place);
        expect(rig.view.target.x).toBeCloseTo(750);
        rig.advance(0.6, place);

        expect(rig.view.target.x).toBeCloseTo(1500);
        expect(rig.view.target.z).toBeCloseTo(-1000);
        expect(rig.distanceToTarget).toBeCloseTo(2000);
        expect(rig.advance(0.1, place)).toBe(false);
    });

    it('is there at once with reduced motion, and ends the flight with a key', () => {
        const place = { x: 1500, y: 1000, z: 0 };
        const still = setup({ reducedMotion: () => true }).rig;
        still.flyTo(place, 0);
        still.advance(0.01, place);
        expect(still.view.target.x).toBeCloseTo(1500);

        const { rig } = setup();
        rig.flyTo(place, 0);
        rig.advance(0.5, place);
        press('keydown', 'KeyW');
        rig.advance(0.1, place);
        press('keyup', 'KeyW');
        const { x } = rig.view.target;
        rig.advance(0.5, place);
        expect(rig.view.target.x).toBeCloseTo(x);
    });

    describe('arrival at an opened region (FR-CAM-011)', () => {
        it('zooms in to the start view and stays there', () => {
            const { rig } = setup();
            const distance = rig.distanceToTarget;

            rig.arriveAt(VIEW);
            expect(rig.distanceToTarget).toBeCloseTo(1.2 * distance);
            rig.advance(1.25, undefined);
            expect(rig.view.cameraPosition.x).toBeCloseTo(0);
            expect(rig.distanceToTarget).toBeLessThan(1.15 * distance);
            expect(rig.distanceToTarget).toBeGreaterThan(1.05 * distance);
            rig.advance(1.3, undefined);

            expect(rig.view.cameraPosition.x).toBeCloseTo(0);
            expect(rig.view.cameraPosition.y).toBeCloseTo(3000);
            expect(rig.view.cameraPosition.z).toBeCloseTo(2000);
            expect(rig.advance(0.1, undefined)).toBe(false);
        });

        it('is there at once with reduced motion', () => {
            const { rig } = setup({ reducedMotion: () => true });

            rig.arriveAt(VIEW);

            expect(rig.view.cameraPosition.z).toBeCloseTo(2000);
            expect(rig.advance(0.1, undefined)).toBe(false);
        });

        it('ends where the user takes over', () => {
            const { rig, element } = setup();
            rig.arriveAt(VIEW);
            rig.advance(0.5, undefined);

            mouse(element, 'pointerdown', 400, 300);
            mouse(element, 'pointerup', 400, 300);
            const { z } = rig.view.cameraPosition;
            rig.advance(0.5, undefined);

            expect(rig.view.cameraPosition.z).toBeCloseTo(z);
        });

        it('goes on when the region is built again meanwhile', () => {
            const { rig } = setup();
            const higher: ViewState = { cameraPosition: { x: 0, y: 3500, z: 2000 }, target: VIEW.target };
            rig.arriveAt(VIEW);
            rig.advance(0.5, undefined);
            const before = rig.distanceToTarget;

            rig.keepView(higher);
            expect(rig.distanceToTarget).toBeCloseTo(before);
            rig.advance(2.1, undefined);
            expect(rig.view.cameraPosition.y).toBeCloseTo(3500);

            rig.keepView(VIEW);
            expect(rig.view.cameraPosition.y).toBeCloseTo(3000);
        });
    });
});
