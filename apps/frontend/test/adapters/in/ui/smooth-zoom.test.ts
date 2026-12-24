// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Map as LeafletMap } from 'leaflet';
import { SmoothZoom } from '@/adapters/in/ui/smooth-zoom';

describe('SmoothZoom', () => {
    let container: HTMLElement;
    let map: LeafletMap;
    let ended: number;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement('div');
        Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
        document.body.replaceChildren(container);
        map = new LeafletMap(container, { zoomSnap: 0, minZoom: 4, maxZoom: 10 }).setView([47, 11], 7, { animate: false });
        ended = 0;
        map.on('moveend', () => ended++);
        new SmoothZoom(map, window as unknown as Window);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const wheel = (deltaY: number, ctrlKey = true): Event => {
        const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
        // happy-dom ignores these in the constructor
        Object.defineProperties(event, { ctrlKey: { value: ctrlKey }, clientX: { value: 600 }, clientY: { value: 150 } });
        container.dispatchEvent(event);
        return event;
    };
    const gesture = (type: string, scale: number): Event => {
        const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 600, clientY: 150 });
        container.dispatchEvent(event);
        return event;
    };
    const nextFrame = (): void => {
        vi.advanceTimersByTime(20);
    };

    it('follows a pinch of wheel events at once and keeps the place below the pointer', () => {
        const place = map.containerPointToLatLng([600, 150]);
        expect(wheel(-10).defaultPrevented).toBe(true);
        wheel(-10);
        nextFrame();
        expect(map.getZoom()).toBeCloseTo(7 + 0.2 / Math.LN2, 5);
        const { x, y } = map.latLngToContainerPoint(place);
        expect(Math.abs(x - 600)).toBeLessThan(2);
        expect(Math.abs(y - 150)).toBeLessThan(2);
        expect(ended).toBe(0);

        vi.advanceTimersByTime(200);
        expect(ended).toBe(1);
    });

    it('stops at the limits and does not leap with a mouse wheel', () => {
        wheel(-1000);
        nextFrame();
        expect(map.getZoom()).toBeLessThan(8);
        for (let i = 0; i < 20; i++) wheel(-40);
        nextFrame();
        expect(map.getZoom()).toBe(10);
        // turning back works at once
        wheel(10);
        nextFrame();
        expect(map.getZoom()).toBeLessThan(10);
    });

    it('follows scrolling without dropping events and keeps the place below the pointer', () => {
        const place = map.containerPointToLatLng([600, 150]);
        for (let i = 0; i < 40; i++) {
            expect(wheel(-10, false).defaultPrevented).toBe(true);
            nextFrame();
        }
        expect(map.getZoom()).toBeGreaterThan(8.8);
        expect(ended).toBe(0);

        vi.advanceTimersByTime(400);
        expect(map.getZoom()).toBeCloseTo(9, 5);
        const { x, y } = map.latLngToContainerPoint(place);
        expect(Math.abs(x - 600)).toBeLessThan(2);
        expect(Math.abs(y - 150)).toBeLessThan(2);
        expect(ended).toBe(1);
    });

    it('eases a step of a mouse wheel', () => {
        wheel(-100, false);
        nextFrame();
        expect(map.getZoom()).toBeGreaterThan(7);
        expect(map.getZoom()).toBeLessThan(7.3);
        vi.advanceTimersByTime(400);
        expect(map.getZoom()).toBeCloseTo(7.5, 5);
    });

    it('comes to rest when dragging begins', () => {
        wheel(-100, false);
        nextFrame();
        container.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(ended).toBe(1);
        const zoom = map.getZoom();
        vi.advanceTimersByTime(400);
        expect(map.getZoom()).toBe(zoom);
        expect(ended).toBe(1);
    });

    it('follows the gesture events of Safari', () => {
        expect(gesture('gesturestart', 1).defaultPrevented).toBe(true);
        gesture('gesturechange', 2);
        nextFrame();
        expect(map.getZoom()).toBeCloseTo(8, 5);
        gesture('gesturechange', 0.5);
        gesture('gestureend', 0.5);
        expect(map.getZoom()).toBeCloseTo(6, 5);
        expect(ended).toBe(1);
    });
});
