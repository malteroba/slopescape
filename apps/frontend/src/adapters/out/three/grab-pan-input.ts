/** Receives the drags that pan the view; positions are client pixels, times `event.timeStamp` milliseconds. */
export interface GrabPanHandler {
    start(clientX: number, clientY: number, timeMs: number): void;
    move(clientX: number, clientY: number, timeMs: number): void;
    /** `released`: the pointer was lifted (glide may follow); otherwise the drag was taken over or cancelled. */
    end(timeMs: number, released: boolean): void;
}

/** Receives the one-finger drags that rotate the view (double tap and drag); moves are client pixel deltas. */
export interface TapRotateHandler {
    start(): void;
    move(deltaX: number, deltaY: number): void;
    end(): void;
}

/** A tap is lifted within this time after touching down, and the second tap of a double tap follows within it. */
export const DOUBLE_TAP_MS = 300;
/** A tap moves less than this (client pixels). */
export const TAP_SLOP_PX = 10;
/** The second tap of a double tap touches down at most this far from the first one (client pixels). */
export const DOUBLE_TAP_SLOP_PX = 40;

interface Tap {
    x: number;
    y: number;
    timeMs: number;
}

/**
 * Pointer drags for grab panning: the left mouse button without Ctrl/Meta/Shift (with them, `OrbitControls`
 * rotates), or one finger. A second finger ends the drag and leaves the gesture to `OrbitControls` (pinch and
 * rotate); the remaining finger only pans again after all fingers were lifted, so the view does not jump.
 * A finger that touches down again right after a tap (double tap and drag) rotates instead of panning.
 */
export class GrabPanInput {
    private readonly touches = new Set<number>();
    private pointerId: number | undefined;
    private mode: 'pan' | 'rotate' = 'pan';
    /** Where the current one-finger touch went down and how far it moved, to tell a tap from a drag. */
    private touchDown: (Tap & { movedPx: number }) | undefined;
    private lastTap: Tap | undefined;
    private last: { x: number; y: number } = { x: 0, y: 0 };
    /** Where the left mouse button went down and how far the mouse moved since, to tell a click from a drag. */
    private mouseDown: (Tap & { movedPx: number }) | undefined;
    /** A single tap waits this long for a second one (double tap and drag), so rotating selects nothing. */
    private pendingTap: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly element: HTMLElement,
        private readonly handler: GrabPanHandler,
        private readonly rotateHandler?: TapRotateHandler,
        /** A click or a single tap (no drag) at client pixels; `touch` for a finger. */
        private readonly tapHandler?: (x: number, y: number, touch: boolean) => void
    ) {
        element.addEventListener('pointerdown', (event) => this.onDown(event));
        element.addEventListener('pointermove', (event) => this.onMove(event));
        element.addEventListener('pointerup', (event) => this.onUp(event, true));
        element.addEventListener('pointercancel', (event) => this.onUp(event, false));
    }

    private onDown(event: PointerEvent): void {
        if (event.pointerType === 'mouse') {
            const modified = event.ctrlKey || event.metaKey || event.shiftKey;
            if (event.button === 0 && !modified) {
                this.mouseDown = { x: event.clientX, y: event.clientY, timeMs: event.timeStamp, movedPx: 0 };
                this.start(event, 'pan');
            }
            return;
        }
        clearTimeout(this.pendingTap);
        this.pendingTap = undefined;
        this.touches.add(event.pointerId);
        if (this.touches.size === 1) {
            const doubleTap = this.rotateHandler !== undefined && this.followsTap(event);
            this.lastTap = undefined;
            this.touchDown = { x: event.clientX, y: event.clientY, timeMs: event.timeStamp, movedPx: 0 };
            this.start(event, doubleTap ? 'rotate' : 'pan');
        } else {
            this.touchDown = undefined;
            this.lastTap = undefined;
            this.stop(event.timeStamp, false);
        }
    }

    private onMove(event: PointerEvent): void {
        if (event.pointerId !== this.pointerId) return;
        if (this.mouseDown && event.pointerType === 'mouse') {
            const movedPx = Math.hypot(event.clientX - this.mouseDown.x, event.clientY - this.mouseDown.y);
            this.mouseDown.movedPx = Math.max(this.mouseDown.movedPx, movedPx);
        }
        if (this.touchDown) {
            const movedPx = Math.hypot(event.clientX - this.touchDown.x, event.clientY - this.touchDown.y);
            this.touchDown.movedPx = Math.max(this.touchDown.movedPx, movedPx);
        }
        if (this.mode === 'rotate') {
            this.rotateHandler?.move(event.clientX - this.last.x, event.clientY - this.last.y);
            this.last = { x: event.clientX, y: event.clientY };
        } else {
            this.handler.move(event.clientX, event.clientY, event.timeStamp);
        }
    }

    private onUp(event: PointerEvent, released: boolean): void {
        this.touches.delete(event.pointerId);
        if (event.pointerId !== this.pointerId) return;
        const click = this.mouseDown;
        this.mouseDown = undefined;
        if (event.pointerType === 'mouse' && released && click && click.movedPx < TAP_SLOP_PX) {
            this.tapHandler?.(event.clientX, event.clientY, false);
        }
        const down = this.touchDown;
        // only a plain tap can start a double tap, not the second tap of one
        const tapped =
            released &&
            this.mode === 'pan' &&
            down !== undefined &&
            event.timeStamp - down.timeMs <= DOUBLE_TAP_MS &&
            down.movedPx < TAP_SLOP_PX;
        this.lastTap = tapped ? { x: down.x, y: down.y, timeMs: event.timeStamp } : undefined;
        if (tapped && this.tapHandler) {
            const { x, y } = down;
            this.pendingTap = setTimeout(() => {
                this.pendingTap = undefined;
                this.tapHandler?.(x, y, true);
            }, DOUBLE_TAP_MS);
        }
        this.touchDown = undefined;
        this.stop(event.timeStamp, released);
    }

    private followsTap(event: PointerEvent): boolean {
        const tap = this.lastTap;
        return (
            tap !== undefined &&
            event.timeStamp - tap.timeMs <= DOUBLE_TAP_MS &&
            Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= DOUBLE_TAP_SLOP_PX
        );
    }

    private start(event: PointerEvent, mode: 'pan' | 'rotate'): void {
        this.pointerId = event.pointerId;
        this.mode = mode;
        // keeps the moves coming when the pointer leaves the canvas
        this.element.setPointerCapture?.(event.pointerId);
        if (mode === 'rotate') {
            this.last = { x: event.clientX, y: event.clientY };
            this.rotateHandler?.start();
        } else {
            this.handler.start(event.clientX, event.clientY, event.timeStamp);
        }
    }

    private stop(timeMs: number, released: boolean): void {
        if (this.pointerId === undefined) return;
        this.pointerId = undefined;
        if (this.mode === 'rotate') this.rotateHandler?.end();
        else this.handler.end(timeMs, released);
        this.mode = 'pan';
    }
}
