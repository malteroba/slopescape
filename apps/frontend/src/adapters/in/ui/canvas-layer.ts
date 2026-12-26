import { CRS, LatLng, Layer, type LeafletEventHandlerFn, type Map as LeafletMap, type ZoomAnimEvent } from 'leaflet';
import type { GeoPoint } from '@/domain/shared/geo';

/** Position on the map's container = position at zoom 0 × `scale` + (`x`, `y`). */
export interface MapView {
    readonly scale: number;
    readonly x: number;
    readonly y: number;
    /** Size of the container. */
    readonly width: number;
    readonly height: number;
}

type Placement = Pick<MapView, 'scale' | 'x' | 'y'>;

/**
 * A layer drawn anew in every frame while the map moves and zooms, so that lines and symbols stay sharp and keep their
 * size. Leaflet's own renderers enlarge the finished picture during a zoom and draw anew only at its end.
 */
export abstract class CanvasLayer extends Layer {
    private canvas: HTMLCanvasElement | undefined;
    /** Moves by 1 px in the CSS transition Leaflet zooms the images with, so its position is their progress. */
    private progress: HTMLElement | undefined;
    private placement: Placement = { scale: 1, x: 0, y: 0 };
    private frame: number | undefined;

    /** `pane`: an existing pane of the map. */
    protected constructor(pane: string) {
        super();
        // `Layer` itself takes no options
        this.options = { pane };
    }

    /** Draws the layer on the empty canvas, in CSS pixels. */
    protected abstract paint(context: CanvasRenderingContext2D, view: MapView): void;

    override onAdd(map: LeafletMap): this {
        const doc = map.getContainer().ownerDocument;
        this.canvas = doc.createElement('canvas');
        // clicks and the pointer are for the map
        Object.assign(this.canvas.style, { position: 'absolute', pointerEvents: 'none' });
        this.progress = doc.createElement('div');
        this.progress.className = 'leaflet-zoom-animated';
        this.getPane()!.append(this.canvas, this.progress);
        this.showCurrentPlacement();
        return this;
    }

    override onRemove(): this {
        this.stopAnimation();
        this.canvas?.remove();
        this.progress?.remove();
        return this;
    }

    override getEvents(): Record<string, LeafletEventHandlerFn> {
        const show = (): void => this.showCurrentPlacement();
        return { move: show, viewreset: show, resize: show, zoomanim: (event) => this.animate(event as ZoomAnimEvent) };
    }

    /** To be called when the content has changed; does nothing before the layer is on a map. */
    protected redraw(): void {
        const { canvas } = this;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const { x: width, y: height } = this._map.getSize();
        const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
        // stays over the container while the panes move with the map
        const corner = this._map.containerPointToLayerPoint([0, 0]);
        canvas.style.transform = `translate3d(${corner.x}px, ${corner.y}px, 0)`;
        const pixels = { width: Math.round(width * ratio), height: Math.round(height * ratio) };
        if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
            Object.assign(canvas, pixels);
            Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        this.paint(context, { ...this.placement, width, height });
    }

    private showCurrentPlacement(): void {
        this.stopAnimation();
        const corner = this._map.containerPointToLayerPoint([0, 0]);
        const origin = this._map.getPixelOrigin().add(corner);
        this.placement = { scale: this._map.getZoomScale(this._map.getZoom(), 0), x: -origin.x, y: -origin.y };
        this.redraw();
    }

    /** Follows a zoom Leaflet leaves to a CSS transition (zoom buttons, double click, moving to results). */
    private animate({ center, zoom }: ZoomAnimEvent): void {
        this.stopAnimation();
        const from = this.placement;
        const to = this.placementAt(center, zoom);
        const { progress } = this;
        const window = progress?.ownerDocument.defaultView;
        if (!progress || !window) return;
        progress.style.transform = 'translateX(1px)';
        const step = (): void => {
            const share = new window.DOMMatrixReadOnly(window.getComputedStyle(progress).transform).m41;
            // the transition moves and scales evenly, not by zoom levels
            const between = (a: number, b: number): number => a + (b - a) * share;
            this.placement = { scale: between(from.scale, to.scale), x: between(from.x, to.x), y: between(from.y, to.y) };
            this.redraw();
            this.frame = window.requestAnimationFrame(step);
        };
        this.frame = window.requestAnimationFrame(step);
    }

    /** Leaflet reports a `move` at the end of its transition. */
    private stopAnimation(): void {
        if (this.frame !== undefined) cancelAnimationFrame(this.frame);
        this.frame = undefined;
        if (this.progress) this.progress.style.transform = 'translateX(0)';
    }

    private placementAt(center: LatLng, zoom: number): Placement {
        const origin = this._map.project(center, zoom).subtract(this._map.getSize().divideBy(2));
        return { scale: this._map.getZoomScale(zoom, 0), x: -origin.x, y: -origin.y };
    }
}

/** Position at zoom 0, for `MapView`. */
export const toZoom0 = ({ lon, lat }: GeoPoint): { x: number; y: number } => CRS.EPSG3857.latLngToPoint(new LatLng(lat, lon), 0);
