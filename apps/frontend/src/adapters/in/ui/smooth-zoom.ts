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
/** Scrolling this far zooms by one level; a step of a mouse wheel (100 to 120) by about half a level. */
const SCROLL_PX_PER_LEVEL = 200;
/** Firefox can give the steps of a mouse wheel in lines, three at a time. */
const PX_PER_LINE = 100 / 3;
/** Scrolling approaches its zoom with this time constant, so the steps of a mouse wheel do not leap. */
const SCROLL_EASE_MS = 50;
/** Wheel events have no end: the zoom is over after this pause; long enough for scrolling to come to rest. */
const PAUSE_MS = { pinch: 150, scroll: 300 };

interface Zooming {
    /** The place that stays at the position of the pointer. */
    anchor: LatLng;
    position: Point;
    /** Where the fingers or the wheel want to go. */
    zoom: number;
    /** Scrolling: time of the last frame, to approach the zoom; a pinch is followed at once. */
    easedAt: number | undefined;
}

/**
 * Pinching or scrolling with two fingers on a trackpad and turning a mouse wheel zoom smoothly around the pointer. Replaces
 * `scrollWheelZoom` of Leaflet, which collects wheel events into short animations and drops those that come while one
 * runs; in Safari Leaflet ignores a pinch, so the browser would zoom the page.
 */
export class SmoothZoom {
    private readonly internals: MapInternals;
    private zooming: Zooming | undefined;
    private gestureStartZoom: number | undefined;
    private frame: number | undefined;
    private pause: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly map: LeafletMap,
        private readonly window: Window
    ) {
        this.internals = map as unknown as MapInternals;
        const container = map.getContainer();
        map.scrollWheelZoom.disable();
        container.addEventListener('wheel', (event) => this.onWheel(event), { passive: false });
        // dragging must not begin while the zoom comes to rest
        container.addEventListener('pointerdown', () => this.end(), { capture: true });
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
        event.preventDefault();
        // scrolling sideways does nothing
        if (this.gestureStartZoom !== undefined || event.deltaY === 0 || !this.start(event)) return;
        const zooming = this.zooming!;
        this.follow(event);
        if (event.ctrlKey) {
            zooming.easedAt = undefined;
            const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY));
            this.zoomTo(zooming.zoom - delta / WHEEL_DELTA_PER_E / Math.LN2);
        } else {
            zooming.easedAt ??= this.window.performance.now();
            const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * PX_PER_LINE : event.deltaY;
            this.zoomTo(zooming.zoom - delta / SCROLL_PX_PER_LEVEL);
        }
        clearTimeout(this.pause);
        this.pause = setTimeout(() => this.end(), event.ctrlKey ? PAUSE_MS.pinch : PAUSE_MS.scroll);
    }

    /** False while an animation of Leaflet runs, e.g. after a click on a zoom button. */
    private start(event: { clientX: number; clientY: number }): boolean {
        if (this.zooming) return true;
        if (this.internals._animatingZoom) return false;
        this.internals._stop();
        const position = this.positionOf(event);
        this.zooming = { anchor: this.map.containerPointToLatLng(position), position, zoom: this.map.getZoom(), easedAt: undefined };
        this.internals._moveStart(true, false);
        return true;
    }

    /** The pointer can move while the zoom goes on, e.g. with the momentum of a trackpad. */
    private follow(event: { clientX: number; clientY: number }): void {
        const position = this.positionOf(event);
        if (!this.zooming || position.equals(this.zooming.position)) return;
        this.zooming.position = position;
        this.zooming.anchor = this.map.containerPointToLatLng(position);
    }

    private positionOf({ clientX, clientY }: { clientX: number; clientY: number }): Point {
        const { left, top } = this.map.getContainer().getBoundingClientRect();
        return point(clientX - left, clientY - top);
    }

    private zoomTo(zoom: number): void {
        if (!this.zooming) return;
        this.zooming.zoom = Math.max(this.map.getMinZoom(), Math.min(this.map.getMaxZoom(), zoom));
        // several events can come within a frame
        this.frame ??= this.window.requestAnimationFrame(() => this.onFrame());
    }

    private onFrame(): void {
        this.frame = undefined;
        if (!this.zooming) return;
        const { zoom, easedAt } = this.zooming;
        if (easedAt === undefined) {
            this.move(zoom);
            return;
        }
        const now = this.window.performance.now();
        const rest = (zoom - this.map.getZoom()) * Math.exp(-(now - easedAt) / SCROLL_EASE_MS);
        this.zooming.easedAt = now;
        if (Math.abs(rest) < 0.001) {
            this.zooming.easedAt = undefined;
            this.move(zoom);
            return;
        }
        this.move(zoom - rest);
        this.frame = this.window.requestAnimationFrame(() => this.onFrame());
    }

    /** The place below the pointer stays there. */
    private move(zoom: number): void {
        if (!this.zooming) return;
        const { anchor, position } = this.zooming;
        const fromCenter: PointExpression = position.subtract(this.map.getSize().divideBy(2));
        const center = this.map.unproject(this.map.project(anchor, zoom).subtract(fromCenter), zoom);
        this.internals._move(center, zoom, { pinch: true, round: false });
    }

    private end(): void {
        if (!this.zooming) return;
        clearTimeout(this.pause);
        if (this.frame !== undefined) {
            this.window.cancelAnimationFrame(this.frame);
            this.frame = undefined;
            this.move(this.zooming.zoom);
        }
        this.zooming = undefined;
        // without `pinch` the tile layer removes the images of the zoom levels it passed
        this.map.fire('zoom');
        this.internals._moveEnd(true);
    }
}
