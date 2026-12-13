import { describe, expect, it } from 'vitest';
import { CanvasLandCoverRasterizer, type RasterCanvas } from '@/adapters/out/canvas/canvas-land-cover-rasterizer';

function recordingCanvas(calls: string[]): { create: (width: number, height: number) => RasterCanvas; bitmap: ImageBitmap } {
    const bitmap = {} as ImageBitmap;
    const context = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: 'butt',
        lineJoin: 'miter',
        fillRect: (...args: number[]) => calls.push(`fillRect ${args.join(',')} ${context.fillStyle}`),
        beginPath: () => calls.push('beginPath'),
        moveTo: (x: number, y: number) => calls.push(`moveTo ${x},${y}`),
        lineTo: (x: number, y: number) => calls.push(`lineTo ${x},${y}`),
        closePath: () => calls.push('closePath'),
        fill: (rule: string) => calls.push(`fill ${rule} ${context.fillStyle}${erasing()}`),
        stroke: () => calls.push(`stroke ${context.strokeStyle} ${context.lineWidth} ${context.lineCap}${erasing()}`),
        globalCompositeOperation: 'source-over',
        clip: (rule: string) => calls.push(`clip ${rule}`),
        save: () => calls.push('save'),
        restore: () => calls.push('restore'),
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
        createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image: ImageData) => calls.push(`putImageData ${image.width}x${image.height} ${image.data.join(',')}`),
        drawImage: (_source: unknown, ...args: number[]) =>
            calls.push(`drawImage ${args.join(',')} ${String(context.imageSmoothingEnabled)} ${context.imageSmoothingQuality}`),
    };
    const erasing = (): string => (context.globalCompositeOperation === 'source-over' ? '' : ` ${context.globalCompositeOperation}`);
    return {
        bitmap,
        create: (width, height) => {
            calls.push(`canvas ${width}x${height}`);
            return { getContext: () => context as never, transferToImageBitmap: () => bitmap };
        },
    };
}

describe('CanvasLandCoverRasterizer', () => {
    it('paints the background, even-odd fills and round strokes in order', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        const image = await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            background: 0xf4f6f8,
            shapes: [
                { type: 'fill', color: 0x3f6b4a, rings: [[0, 0, 2, 0, 2, 2]] },
                { type: 'stroke', color: 0x0000ff, width: 1.5, points: [0, 1, 3, 1], closed: false },
            ],
        });

        expect(image).toBe(canvas.bitmap);
        expect(calls).toEqual([
            'canvas 4x3',
            'fillRect 0,0,4,3 #f4f6f8',
            // the shapes are painted on a layer of their own, then drawn over the ground
            'canvas 4x3',
            'beginPath',
            'moveTo 0,0',
            'lineTo 2,0',
            'lineTo 2,2',
            'closePath',
            'fill evenodd #3f6b4a',
            'beginPath',
            'moveTo 0,1',
            'lineTo 3,1',
            'stroke #0000ff 1.5 round',
            'drawImage 0,0 false low',
        ]);
    });

    it('erases ground-coloured shapes from the shapes painted before, so the ground shows there', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            background: 0xf4f6f8,
            shapes: [
                { type: 'fill', color: 0x3f6b4a, rings: [[0, 0, 2, 0, 2, 2]] },
                { type: 'stroke', color: 'ground', width: 2, points: [0, 1, 3, 1], closed: false },
                { type: 'fill', color: 0x777777, rings: [[0, 0, 1, 0, 1, 1]] },
            ],
        });

        expect(calls.filter((call) => call.startsWith('fill ') || call.startsWith('stroke '))).toEqual([
            'fill evenodd #3f6b4a',
            'stroke #000000 2 round destination-out',
            'fill evenodd #777777',
        ]);
    });

    it('paints clipped shapes only inside the clip rings and closes closed strokes', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            background: 0xf4f6f8,
            shapes: [
                {
                    type: 'clip',
                    rings: [[0, 0, 2, 0, 2, 2]],
                    shapes: [{ type: 'stroke', color: 0xf4f6f8, width: 2, points: [0, 1, 3, 1, 3, 2], closed: true }],
                },
            ],
        });

        expect(calls.slice(3, -1)).toEqual([
            'save',
            'beginPath',
            'moveTo 0,0',
            'lineTo 2,0',
            'lineTo 2,2',
            'closePath',
            'clip evenodd',
            'beginPath',
            'moveTo 0,1',
            'lineTo 3,1',
            'lineTo 3,2',
            'closePath',
            'stroke #f4f6f8 2 round',
            'restore',
        ]);
    });

    it('stretches the ground image smoothed over the background before the shapes', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            background: 0xf4f6f8,
            ground: { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255]) },
            shapes: [{ type: 'fill', color: 0x3f6b4a, rings: [[0, 0, 2, 0, 2, 2]] }],
        });

        expect(calls.slice(0, 5)).toEqual([
            'canvas 4x3',
            'fillRect 0,0,4,3 #f4f6f8',
            'canvas 1x1',
            'putImageData 1x1 1,2,3,255',
            'drawImage 0,0,4,3 true high',
        ]);
        expect(calls.slice(5, 7)).toEqual(['canvas 4x3', 'beginPath']);
    });

    it('fills and strokes the ground facets in their colours, with vertices on the sample centres', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 4,
            background: 0xf4f6f8,
            ground: { gridWidth: 2, gridHeight: 2, indices: Uint32Array.from([0, 2, 1]), colors: Uint32Array.from([0x123456]) },
            shapes: [],
        });

        expect(calls.slice(2, 9)).toEqual([
            'beginPath',
            'moveTo 1,1',
            'lineTo 1,3',
            'lineTo 3,1',
            'closePath',
            'fill undefined #123456',
            'stroke #123456 1 butt',
        ]);
    });
});
