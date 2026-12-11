import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverDrawing } from '@/domain/land-cover';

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
>;

export interface RasterCanvas {
    getContext(type: '2d'): Context | null;
    transferToImageBitmap(): ImageBitmap;
}

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Draws land cover with the 2D canvas API on an `OffscreenCanvas`. */
export class CanvasLandCoverRasterizer implements LandCoverRasterizer {
    constructor(private readonly createCanvas: (width: number, height: number) => RasterCanvas = (w, h) => new OffscreenCanvas(w, h)) {}

    async rasterize({ width, height, background, fills, strokes }: LandCoverDrawing): Promise<ImageBitmap> {
        const canvas = this.createCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('2D canvas is not supported');
        context.fillStyle = css(background);
        context.fillRect(0, 0, width, height);
        for (const { color, rings } of fills) {
            context.beginPath();
            for (const ring of rings) {
                trace(context, ring);
                context.closePath();
            }
            context.fillStyle = css(color);
            context.fill('evenodd');
        }
        context.lineCap = 'round';
        context.lineJoin = 'round';
        for (const { color, width: lineWidth, points } of strokes) {
            context.beginPath();
            trace(context, points);
            context.strokeStyle = css(color);
            context.lineWidth = lineWidth;
            context.stroke();
        }
        return canvas.transferToImageBitmap();
    }
}

function trace(context: Context, points: readonly number[]): void {
    for (let i = 0; i + 1 < points.length; i += 2) {
        if (i === 0) context.moveTo(points[i]!, points[i + 1]!);
        else context.lineTo(points[i]!, points[i + 1]!);
    }
}
