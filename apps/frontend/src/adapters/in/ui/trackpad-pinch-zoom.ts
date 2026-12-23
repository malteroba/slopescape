import { type LatLng, type Map as LeafletMap, type Point, type PointExpression, point } from 'leaflet';

/** What Leaflet's own touch zoom uses to follow the fingers; not in the types, unchanged in all of 1.x. */
interface MapInternals {
    _animatingZoom?: boolean;
    _stop(): void;
    _moveStart(zoomChanged: boolean, noMoveStart: boolean): void;
    _move(center: LatLng, zoom: number, data?: { pinch: boolean; round: boolean }): void;
    _moveEnd(zoomChanged: boolean): void;
}

/** Safari on the Mac: pinching is an event of its own, with the scale since its start. */
interface GestureEvent extends UIEvent {
    readonly scale: number;
    readonly clientX: number;
    readonly clientY: number;
}

/** Chrome and Firefox turn a pinch into wheel events: the scale changes by `exp(-deltaY / 100)`. */
const WHEEL_DELTA_PER_E = 100;
/** Ctrl and a mouse wheel look the same, but with steps of 100 and more. */
const MAX_WHEEL_DELTA = 40;
/** A pinch of wheel events has no end: it is over after this pause. */
const PAUSE_MS = 150;

/**
 * Pinching on a trackpad zooms smoothly around the pointer. Leaflet takes it for a mouse wheel and collects it into short
 * animations, which lag behind the fingers; in Safari it does nothing, so the browser would zoom the page.
 */
export class TrackpadPinchZoom {
    private readonly internals: MapInternals;
    private pinch: { anchor: LatLng; position: Point; zoom: number } | undefined;
    private gestureStartZoom: number | undefined;
    private frame: number | undefined;
    private pause: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly map: LeafletMap,
        private readonly window: Window
    ) {
        this.internals = map as unknown as MapInternals;
        const container = map.getContainer();
        // before Leaflet's own handler of the wheel
        container.addEventListener('wheel', (event) => this.onWheel(event), { capture: true, passive: false });
        // on iPhones and iPads these events accompany touches, which Leaflet handles
        if (window.navigator.maxTouchPoints > 0) return;
        const onGesture = (type: string, listener: (event: GestureEvent) => void): void =>
            container.addEventListener(type, (event) => {
                event.preventDefault();
                listener(event as GestureEvent);
            });
        onGesture('gesturestart', (event) => {
            if (this.start(event)) this.gestureStartZoom = this.map.getZoom();
        });
        onGesture('gesturechange', (event) => {
            if (this.gestureStartZoom !== undefined) this.zoomTo(this.gestureStartZoom + Math.log2(event.scale));
        });
        onGesture('gestureend', () => {
            this.gestureStartZoom = undefined;
            this.end();
        });
    }

    private onWheel(event: WheelEvent): void {
        if (!event.ctrlKey) {
            this.end();
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (this.gestureStartZoom !== undefined || !this.start(event)) return;
        const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY));
        this.zoomTo(this.pinch!.zoom - delta / WHEEL_DELTA_PER_E / Math.LN2);
        clearTimeout(this.pause);
        this.pause = setTimeout(() => this.end(), PAUSE_MS);
    }

    /** False while an animation of Leaflet runs, e.g. after a click on a zoom button. */
    private start(event: { clientX: number; clientY: number }): boolean {
        if (this.pinch) return true;
        if (this.internals._animatingZoom) return false;
        this.internals._stop();
        const { left, top } = this.map.getContainer().getBoundingClientRect();
        const position = point(event.clientX - left, event.clientY - top);
        this.pinch = { anchor: this.map.containerPointToLatLng(position), position, zoom: this.map.getZoom() };
        this.internals._moveStart(true, false);
        return true;
    }

    private zoomTo(zoom: number): void {
        if (!this.pinch) return;
        this.pinch.zoom = Math.max(this.map.getMinZoom(), Math.min(this.map.getMaxZoom(), zoom));
        // several events can come within a frame
        this.frame ??= this.window.requestAnimationFrame(() => this.move());
    }

    /** The place below the pointer stays there. */
    private move(): void {
        this.frame = undefined;
        if (!this.pinch) return;
        const { anchor, position, zoom } = this.pinch;
        const fromCenter: PointExpression = position.subtract(this.map.getSize().divideBy(2));
        const center = this.map.unproject(this.map.project(anchor, zoom).subtract(fromCenter), zoom);
        this.internals._move(center, zoom, { pinch: true, round: false });
    }

    private end(): void {
        if (!this.pinch) return;
        clearTimeout(this.pause);
        if (this.frame !== undefined) {
            this.window.cancelAnimationFrame(this.frame);
            this.move();
        }
        this.pinch = undefined;
        // without `pinch` the tile layer removes the images of the zoom levels it passed
        this.map.fire('zoom');
        this.internals._moveEnd(true);
    }
}
