import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverDrawing, LandCoverPaint } from '@/domain/land-cover';
import type { GroundFacets, RgbaImage } from '@/domain/land-cover-ground';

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
    | 'createImageData'
    | 'putImageData'
    | 'drawImage'
    | 'imageSmoothingEnabled'
    | 'imageSmoothingQuality'
    | 'globalCompositeOperation'
>;

export interface RasterCanvas {
    getContext(type: '2d'): Context | null;
    transferToImageBitmap(): ImageBitmap;
}

/**
 * Creates the helper canvases (the ground image before it is drawn scaled, the layer of the shapes); must be drawable
 * (`CanvasImageSource`).
 */
export type CanvasFactory = (width: number, height: number) => RasterCanvas;

const offscreenCanvas: CanvasFactory = (w, h) => new OffscreenCanvas(w, h);

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Draws land cover with the 2D canvas API on an `OffscreenCanvas`. */
export class CanvasLandCoverRasterizer implements LandCoverRasterizer {
    constructor(private readonly createCanvas: CanvasFactory = offscreenCanvas) {}

    async rasterize({ width, height, background, ground, shapes }: LandCoverDrawing): Promise<ImageBitmap> {
        const canvas = this.createCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('2D canvas is not supported');
        context.fillStyle = css(background);
        context.fillRect(0, 0, width, height);
        if (ground && 'data' in ground) this.drawGround(context, ground, width, height);
        else if (ground) drawFacets(context, ground, width, height);
        // the shapes go onto a layer of their own, so that erasing ('ground') reveals the ground below them
        const layer = this.createCanvas(width, height);
        const shapeContext = layer.getContext('2d');
        if (!shapeContext) throw new Error('2D canvas is not supported');
        shapeContext.lineCap = 'round';
        shapeContext.lineJoin = 'round';
        for (const shape of shapes) {
            if (shape.type !== 'clip') {
                paint(shapeContext, shape);
                continue;
            }
            shapeContext.save();
            traceRings(shapeContext, shape.rings);
            shapeContext.clip('evenodd');
            for (const inner of shape.shapes) paint(shapeContext, inner);
            shapeContext.restore();
        }
        context.drawImage(layer as unknown as CanvasImageSource, 0, 0);
        return canvas.transferToImageBitmap();
    }

    /** Stretches the ground image over the canvas, smoothed (bilinear) between its pixels. */
    private drawGround(context: Context, ground: RgbaImage, width: number, height: number): void {
        const source = this.createCanvas(ground.width, ground.height);
        const sourceContext = source.getContext('2d');
        if (!sourceContext) throw new Error('2D canvas is not supported');
        const pixels = sourceContext.createImageData(ground.width, ground.height);
        pixels.data.set(ground.data);
        sourceContext.putImageData(pixels, 0, 0);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.drawImage(source as unknown as CanvasImageSource, 0, 0, width, height);
    }
}

function paint(context: Context, shape: LandCoverPaint): void {
    const erase = shape.color === 'ground';
    const style = shape.color === 'ground' ? '#000000' : css(shape.color);
    context.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    if (shape.type === 'fill') {
        traceRings(context, shape.rings);
        context.fillStyle = style;
        context.fill('evenodd');
    } else {
        context.beginPath();
        trace(context, shape.points);
        if (shape.closed) context.closePath();
        context.strokeStyle = style;
        context.lineWidth = shape.width;
        context.stroke();
    }
    context.globalCompositeOperation = 'source-over';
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

/**
 * Fills every facet in its colour. Vertices sit on the grid sample centres, as the terrain's uvs. Each facet is also
 * stroked in its colour, so antialiasing leaves no seams between neighbours.
 */
function drawFacets(context: Context, { gridWidth, gridHeight, indices, colors }: GroundFacets, width: number, height: number): void {
    const x = (v: number): number => (((v % gridWidth) + 0.5) * width) / gridWidth;
    const y = (v: number): number => ((Math.floor(v / gridWidth) + 0.5) * height) / gridHeight;
    context.lineWidth = 1;
    context.lineJoin = 'round';
    for (let t = 0; t < colors.length; t++) {
        const a = indices[3 * t]!;
        const b = indices[3 * t + 1]!;
        const c = indices[3 * t + 2]!;
        context.beginPath();
        context.moveTo(x(a), y(a));
        context.lineTo(x(b), y(b));
        context.lineTo(x(c), y(c));
        context.closePath();
        context.fillStyle = context.strokeStyle = css(colors[t]!);
        context.fill();
        context.stroke();
    }
}
