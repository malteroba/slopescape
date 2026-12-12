import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverDrawing, LandCoverPaint } from '@/domain/land-cover';

type Context = Pick<
    OffscreenCanvasRenderingContext2D,
    | 'fillStyle'
    | 'strokeStyle'
    | 'lineWidth'
    | 'lineCap'
    | 'lineJoin'
    | 'fillRect'
    | 'beginPath'
    | 'moveTo'
    | 'lineTo'
    | 'closePath'
    | 'fill'
    | 'stroke'
    | 'clip'
    | 'save'
    | 'restore'
>;

export interface RasterCanvas {
    getContext(type: '2d'): Context | null;
    transferToImageBitmap(): ImageBitmap;
}

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Draws land cover with the 2D canvas API on an `OffscreenCanvas`. */
export class CanvasLandCoverRasterizer implements LandCoverRasterizer {
    constructor(private readonly createCanvas: (width: number, height: number) => RasterCanvas = (w, h) => new OffscreenCanvas(w, h)) {}

    async rasterize({ width, height, background, shapes }: LandCoverDrawing): Promise<ImageBitmap> {
        const canvas = this.createCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('2D canvas is not supported');
        context.fillStyle = css(background);
        context.fillRect(0, 0, width, height);
        context.lineCap = 'round';
        context.lineJoin = 'round';
        for (const shape of shapes) {
            if (shape.type !== 'clip') {
                paint(context, shape);
                continue;
            }
            context.save();
            traceRings(context, shape.rings);
            context.clip('evenodd');
            for (const inner of shape.shapes) paint(context, inner);
            context.restore();
        }
        return canvas.transferToImageBitmap();
    }
}

function paint(context: Context, shape: LandCoverPaint): void {
    if (shape.type === 'fill') {
        traceRings(context, shape.rings);
        context.fillStyle = css(shape.color);
        context.fill('evenodd');
        return;
    }
    context.beginPath();
    trace(context, shape.points);
    if (shape.closed) context.closePath();
    context.strokeStyle = css(shape.color);
    context.lineWidth = shape.width;
    context.stroke();
}

function traceRings(context: Context, rings: readonly number[][]): void {
    context.beginPath();
    for (const ring of rings) {
        trace(context, ring);
        context.closePath();
    }
}

function trace(context: Context, points: readonly number[]): void {
    for (let i = 0; i + 1 < points.length; i += 2) {
        if (i === 0) context.moveTo(points[i]!, points[i + 1]!);
        else context.lineTo(points[i]!, points[i + 1]!);
    }
}
