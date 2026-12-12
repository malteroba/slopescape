/** Receives the drags that pan the view; positions are client pixels, times `event.timeStamp` milliseconds. */
export interface GrabPanHandler {
    start(clientX: number, clientY: number, timeMs: number): void;
    move(clientX: number, clientY: number, timeMs: number): void;
    /** `released`: the pointer was lifted (glide may follow); otherwise the drag was taken over or cancelled. */
    end(timeMs: number, released: boolean): void;
}

/**
 * Pointer drags for grab panning: the left mouse button without Ctrl/Meta/Shift (with them, `OrbitControls`
 * rotates), or one finger. A second finger ends the drag and leaves the gesture to `OrbitControls` (pinch and
 * rotate); the remaining finger only pans again after all fingers were lifted, so the view does not jump.
 */
export class GrabPanInput {
    private readonly touches = new Set<number>();
    private pointerId: number | undefined;

    constructor(
        private readonly element: HTMLElement,
        private readonly handler: GrabPanHandler
    ) {
        element.addEventListener('pointerdown', (event) => this.onDown(event));
        element.addEventListener('pointermove', (event) => {
            if (event.pointerId === this.pointerId) handler.move(event.clientX, event.clientY, event.timeStamp);
        });
        element.addEventListener('pointerup', (event) => this.onUp(event, true));
        element.addEventListener('pointercancel', (event) => this.onUp(event, false));
    }

    private onDown(event: PointerEvent): void {
        if (event.pointerType === 'mouse') {
            const modified = event.ctrlKey || event.metaKey || event.shiftKey;
            if (event.button === 0 && !modified) this.start(event);
            return;
        }
        this.touches.add(event.pointerId);
        if (this.touches.size === 1) this.start(event);
        else this.stop(event.timeStamp, false);
    }

    private onUp(event: PointerEvent, released: boolean): void {
        this.touches.delete(event.pointerId);
        if (event.pointerId === this.pointerId) this.stop(event.timeStamp, released);
    }

    private start(event: PointerEvent): void {
        this.pointerId = event.pointerId;
        // keeps the moves coming when the pointer leaves the canvas
        this.element.setPointerCapture?.(event.pointerId);
        this.handler.start(event.clientX, event.clientY, event.timeStamp);
    }

    private stop(timeMs: number, released: boolean): void {
        if (this.pointerId === undefined) return;
        this.pointerId = undefined;
        this.handler.end(timeMs, released);
    }
}
