// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { type GrabPanHandler, GrabPanInput } from '@/adapters/out/three/grab-pan-input';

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

function setup(): { element: HTMLElement; handler: RecordingHandler } {
    const element = document.createElement('div');
    const handler = new RecordingHandler();
    new GrabPanInput(element, handler);
    return { element, handler };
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

        expect(handler.calls).toEqual(['start 10,20', 'move 15,25', 'end released']);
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
});
