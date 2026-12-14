// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type GrabPanHandler, GrabPanInput, type TapRotateHandler } from '@/adapters/out/three/grab-pan-input';

class RecordingHandler implements GrabPanHandler {
    readonly calls: string[] = [];
    start(x: number, y: number): void {
        this.calls.push(`start ${x},${y}`);
    }
    move(x: number, y: number): void {
        this.calls.push(`move ${x},${y}`);
    }
    end(_timeMs: number, released: boolean): void {
        this.calls.push(`end ${released ? 'released' : 'cancelled'}`);
    }
}

class RecordingRotateHandler implements TapRotateHandler {
    constructor(private readonly calls: string[]) {}
    start(): void {
        this.calls.push('rotate start');
    }
    move(deltaX: number, deltaY: number): void {
        this.calls.push(`rotate ${deltaX},${deltaY}`);
    }
    end(): void {
        this.calls.push('rotate end');
    }
}

function setup(): { element: HTMLElement; handler: RecordingHandler } {
    const element = document.createElement('div');
    const handler = new RecordingHandler();
    new GrabPanInput(element, handler, new RecordingRotateHandler(handler.calls), (x, y, finger) =>
        handler.calls.push(`tap ${x},${y}${finger ? ' touch' : ''}`)
    );
    return { element, handler };
}

/** A finger event at `timeMs` (the event's `timeStamp`). */
function touch(element: HTMLElement, type: string, pointerId: number, timeMs: number, clientX = 0, clientY = 0): void {
    const event = new PointerEvent(type, { pointerType: 'touch', pointerId, clientX, clientY });
    Object.defineProperty(event, 'timeStamp', { value: timeMs });
    element.dispatchEvent(event);
}

/** A touch at `timeMs` that is lifted 100 ms later without moving. */
function tap(element: HTMLElement, pointerId: number, timeMs: number, clientX = 0, clientY = 0): void {
    touch(element, 'pointerdown', pointerId, timeMs, clientX, clientY);
    touch(element, 'pointerup', pointerId, timeMs + 100, clientX, clientY);
}

function pointer(element: HTMLElement, type: string, init: PointerEventInit): void {
    element.dispatchEvent(new PointerEvent(type, { clientX: 0, clientY: 0, ...init }));
}

describe('GrabPanInput (FR-CAM-003)', () => {
    it('pans with the left mouse button', () => {
        const { element, handler } = setup();
        pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 0, clientX: 10, clientY: 20 });
        pointer(element, 'pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 15, clientY: 25 });
        pointer(element, 'pointerup', { pointerType: 'mouse', pointerId: 1 });
        pointer(element, 'pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 30, clientY: 30 });

        expect(handler.calls.filter((call) => !call.startsWith('tap'))).toEqual(['start 10,20', 'move 15,25', 'end released']);
    });

    it('leaves the right button and modified left drags to the orbit controls', () => {
        const { element, handler } = setup();
        pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 2 });
        pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 0, ctrlKey: true });
        pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 0, shiftKey: true });
        pointer(element, 'pointermove', { pointerType: 'mouse', pointerId: 1 });

        expect(handler.calls).toEqual([]);
    });

    it('pans with one finger and hands a second finger over without panning again', () => {
        const { element, handler } = setup();
        pointer(element, 'pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 1, clientY: 1 });
        pointer(element, 'pointerdown', { pointerType: 'touch', pointerId: 2 });
        pointer(element, 'pointermove', { pointerType: 'touch', pointerId: 1 });
        pointer(element, 'pointerup', { pointerType: 'touch', pointerId: 2 });
        pointer(element, 'pointermove', { pointerType: 'touch', pointerId: 1 });
        pointer(element, 'pointerup', { pointerType: 'touch', pointerId: 1 });
        pointer(element, 'pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 2, clientY: 2 });
        pointer(element, 'pointercancel', { pointerType: 'touch', pointerId: 3 });

        expect(handler.calls).toEqual(['start 1,1', 'end cancelled', 'start 2,2', 'end cancelled']);
    });

    it('rotates with one finger after a double tap and drag (FR-CAM-001)', () => {
        const { element, handler } = setup();
        tap(element, 1, 1000, 50, 50);
        touch(element, 'pointerdown', 2, 1300, 60, 55);
        touch(element, 'pointermove', 2, 1320, 70, 50);
        touch(element, 'pointermove', 2, 1340, 75, 60);
        touch(element, 'pointerup', 2, 1360, 75, 60);

        expect(handler.calls).toEqual(['start 50,50', 'end released', 'rotate start', 'rotate 10,-5', 'rotate 5,10', 'rotate end']);
    });

    it('pans again after a double tap and drag ended', () => {
        const { element, handler } = setup();
        tap(element, 1, 1000);
        touch(element, 'pointerdown', 2, 1200);
        touch(element, 'pointerup', 2, 1300);
        touch(element, 'pointerdown', 3, 1400);

        expect(handler.calls.slice(2)).toEqual(['rotate start', 'rotate end', 'start 0,0']);
    });

    it('pans when the second touch comes too late or too far from the tap', () => {
        const { element, handler } = setup();
        tap(element, 1, 1000);
        touch(element, 'pointerdown', 2, 1500);
        touch(element, 'pointerup', 2, 1600, 0, 0);
        touch(element, 'pointerdown', 3, 1700, 100, 0);
        touch(element, 'pointerup', 3, 1800, 100, 0);

        expect(handler.calls).not.toContain('rotate start');
    });

    it('does not count a drag or a long press as the first tap', () => {
        const { element, handler } = setup();
        touch(element, 'pointerdown', 1, 1000);
        touch(element, 'pointermove', 1, 1050, 30, 0);
        touch(element, 'pointerup', 1, 1100, 30, 0);
        touch(element, 'pointerdown', 2, 1200, 30, 0);
        touch(element, 'pointerup', 2, 1250, 30, 0);
        touch(element, 'pointerdown', 3, 2000);
        touch(element, 'pointerup', 3, 2600);
        touch(element, 'pointerdown', 4, 2700);

        expect(handler.calls).not.toContain('rotate start');
    });

    it('hands a second finger over to the orbit controls while rotating', () => {
        const { element, handler } = setup();
        tap(element, 1, 1000);
        touch(element, 'pointerdown', 2, 1200);
        touch(element, 'pointerdown', 3, 1250);
        touch(element, 'pointermove', 2, 1300, 10, 0);

        expect(handler.calls.slice(2)).toEqual(['rotate start', 'rotate end']);
    });

    describe('taps (FR-FEAT-008)', () => {
        afterEach(() => vi.useRealTimers());

        it('reports a mouse click that did not move', () => {
            const { element, handler } = setup();
            pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 0, clientX: 10, clientY: 20 });
            pointer(element, 'pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 10, clientY: 20 });

            expect(handler.calls).toContain('tap 10,20');
        });

        it('reports no tap after a mouse drag', () => {
            const { element, handler } = setup();
            pointer(element, 'pointerdown', { pointerType: 'mouse', pointerId: 1, button: 0, clientX: 10, clientY: 20 });
            pointer(element, 'pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 60, clientY: 20 });
            pointer(element, 'pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 10, clientY: 20 });

            expect(handler.calls.filter((call) => call.startsWith('tap'))).toEqual([]);
        });

        it('reports a single finger tap after the double-tap time', () => {
            vi.useFakeTimers();
            const { element, handler } = setup();
            tap(element, 1, 1000, 5, 6);
            expect(handler.calls).not.toContain('tap 5,6 touch');

            vi.advanceTimersByTime(300);

            expect(handler.calls).toContain('tap 5,6 touch');
        });

        it('selects nothing when the tap starts a double tap and drag', () => {
            vi.useFakeTimers();
            const { element, handler } = setup();
            tap(element, 1, 1000);
            touch(element, 'pointerdown', 2, 1200);
            vi.advanceTimersByTime(1000);

            expect(handler.calls.filter((call) => call.startsWith('tap'))).toEqual([]);
        });
    });
});
