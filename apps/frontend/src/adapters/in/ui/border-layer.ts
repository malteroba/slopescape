import { CanvasLayer, type MapView, toZoom0 } from '@/adapters/in/ui/canvas-layer';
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

/** Points closer than this to the last one are left out. */
const MIN_STEP_PX = 1;

/** The country borders. */
export class BorderLayer extends CanvasLayer {
    private readonly lines: readonly Line[];
    private readonly style: BorderLayerOptions;

    constructor(borders: readonly (readonly GeoPoint[])[], options: BorderLayerOptions) {
        super(options.pane);
        this.lines = borders.map(toLine);
        this.style = { ...options };
    }

    setColor(color: string): void {
        this.style.color = color;
        this.redraw();
    }

    protected override paint(context: CanvasRenderingContext2D, view: MapView): void {
        context.beginPath();
        for (const line of this.lines) {
            const isOutside =
                line.maxX * view.scale + view.x < 0 ||
                line.minX * view.scale + view.x > view.width ||
                line.maxY * view.scale + view.y < 0 ||
                line.minY * view.scale + view.y > view.height;
            if (!isOutside) trace(context, line.points, view);
        }
        context.lineWidth = this.style.weight;
        context.lineJoin = 'round';
        context.lineCap = 'round';
        context.globalAlpha = this.style.opacity;
        context.strokeStyle = this.style.color;
        context.stroke();
    }
}

function toLine(border: readonly GeoPoint[]): Line {
    const points = new Float64Array(border.length * 2);
    const extent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    border.forEach((point, i) => {
        const { x, y } = toZoom0(point);
        points.set([x, y], i * 2);
        extent.minX = Math.min(extent.minX, x);
        extent.minY = Math.min(extent.minY, y);
        extent.maxX = Math.max(extent.maxX, x);
        extent.maxY = Math.max(extent.maxY, y);
    });
    return { points, ...extent };
}

function trace(context: CanvasRenderingContext2D, points: Float64Array, view: MapView): void {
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
