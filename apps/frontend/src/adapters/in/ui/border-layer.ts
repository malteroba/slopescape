import { type LatLng, Layer, type LeafletEventHandlerFn, type Map as LeafletMap, type ZoomAnimEvent } from 'leaflet';
import type { GeoPoint } from '@/domain/shared/geo';

export interface BorderLayerOptions {
    /** An existing pane of the map. */
    pane: string;
    weight: number;
    opacity: number;
    color: string;
}

/** A line in pixels of zoom 0 (`x, y, x, y, …`) with its extent. */
interface Line {
    readonly points: Float64Array;
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
}

/** Position on the map's container = position at zoom 0 × `scale` + (`x`, `y`). */
interface View {
    readonly scale: number;
    readonly x: number;
    readonly y: number;
}

/** Points closer than this to the last one are left out. */
const MIN_STEP_PX = 1;

/**
 * Lines that keep their width while the map zooms: Leaflet's own renderers enlarge the finished picture during a zoom, which
 * makes lines thick and blurred, and draw anew only at its end. This one draws every frame.
 */
export class BorderLayer extends Layer {
    private readonly borders: readonly (readonly GeoPoint[])[];
    private readonly style: BorderLayerOptions;
    private canvas: HTMLCanvasElement | undefined;
    /** Moves by 1 px in the CSS transition Leaflet zooms the images with, so its position is their progress. */
    private progress: HTMLElement | undefined;
    private lines: readonly Line[] = [];
    private view: View = { scale: 1, x: 0, y: 0 };
    private frame: number | undefined;

    constructor(borders: readonly (readonly GeoPoint[])[], options: BorderLayerOptions) {
        super();
        // `Layer` itself takes no options
        this.options = { pane: options.pane };
        this.borders = borders;
        this.style = { ...options };
    }

    override onAdd(map: LeafletMap): this {
        this.lines = this.borders.map((border) => toLine(map, border));
        const doc = map.getContainer().ownerDocument;
        this.canvas = doc.createElement('canvas');
        this.canvas.style.position = 'absolute';
        this.progress = doc.createElement('div');
        this.progress.className = 'leaflet-zoom-animated';
        this.getPane()!.append(this.canvas, this.progress);
        this.showCurrentView();
        return this;
    }

    override onRemove(): this {
        this.stopAnimation();
        this.canvas?.remove();
        this.progress?.remove();
        return this;
    }

    override getEvents(): Record<string, LeafletEventHandlerFn> {
        const show = (): void => this.showCurrentView();
        return { move: show, viewreset: show, resize: show, zoomanim: (event) => this.animate(event as ZoomAnimEvent) };
    }

    setColor(color: string): void {
        this.style.color = color;
        this.draw();
    }

    private showCurrentView(): void {
        this.stopAnimation();
        const corner = this._map.containerPointToLayerPoint([0, 0]);
        const origin = this._map.getPixelOrigin().add(corner);
        this.view = { scale: this._map.getZoomScale(this._map.getZoom(), 0), x: -origin.x, y: -origin.y };
        this.draw();
    }

    /** Follows a zoom Leaflet leaves to a CSS transition (zoom buttons, double click, moving to results). */
    private animate({ center, zoom }: ZoomAnimEvent): void {
        this.stopAnimation();
        const from = this.view;
        const to = this.viewAt(center, zoom);
        const { progress } = this;
        const window = progress?.ownerDocument.defaultView;
        if (!progress || !window) return;
        progress.style.transform = 'translateX(1px)';
        const step = (): void => {
            const share = new window.DOMMatrixReadOnly(window.getComputedStyle(progress).transform).m41;
            // the transition moves and scales evenly, not by zoom levels
            const between = (a: number, b: number): number => a + (b - a) * share;
            this.view = { scale: between(from.scale, to.scale), x: between(from.x, to.x), y: between(from.y, to.y) };
            this.draw();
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

    private viewAt(center: LatLng, zoom: number): View {
        const origin = this._map.project(center, zoom).subtract(this._map.getSize().divideBy(2));
        return { scale: this._map.getZoomScale(zoom, 0), x: -origin.x, y: -origin.y };
    }

    private draw(): void {
        const { canvas, view, style } = this;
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
        context.beginPath();
        for (const line of this.lines) {
            const isOutside =
                line.maxX * view.scale + view.x < 0 ||
                line.minX * view.scale + view.x > width ||
                line.maxY * view.scale + view.y < 0 ||
                line.minY * view.scale + view.y > height;
            if (!isOutside) trace(context, line.points, view);
        }
        context.lineWidth = style.weight;
        context.lineJoin = 'round';
        context.lineCap = 'round';
        context.globalAlpha = style.opacity;
        context.strokeStyle = style.color;
        context.stroke();
    }
}

function toLine(map: LeafletMap, border: readonly GeoPoint[]): Line {
    const points = new Float64Array(border.length * 2);
    const extent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    border.forEach(({ lon, lat }, i) => {
        const { x, y } = map.project([lat, lon], 0);
        points.set([x, y], i * 2);
        extent.minX = Math.min(extent.minX, x);
        extent.minY = Math.min(extent.minY, y);
        extent.maxX = Math.max(extent.maxX, x);
        extent.maxY = Math.max(extent.maxY, y);
    });
    return { points, ...extent };
}

function trace(context: CanvasRenderingContext2D, points: Float64Array, view: View): void {
    let lastX = Infinity;
    let lastY = Infinity;
    for (let i = 0; i < points.length; i += 2) {
        const x = points[i]! * view.scale + view.x;
        const y = points[i + 1]! * view.scale + view.y;
        if (i === 0) context.moveTo(x, y);
        else if (i + 2 < points.length && Math.abs(x - lastX) < MIN_STEP_PX && Math.abs(y - lastY) < MIN_STEP_PX) continue;
        else context.lineTo(x, y);
        lastX = x;
        lastY = y;
    }
}
