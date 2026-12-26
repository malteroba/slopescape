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
        fill: (rule: string) => calls.push(`fill ${rule} ${context.fillStyle}`),
        stroke: () => calls.push(`stroke ${context.strokeStyle} ${context.lineWidth} ${context.lineCap}`),
        clip: (rule: string) => calls.push(`clip ${rule}`),
        save: () => calls.push('save'),
        restore: () => calls.push('restore'),
    };
    return {
        bitmap,
        create: (width, height) => {
            calls.push(`canvas ${width}x${height}`);
            return { getContext: () => context as never, transferToImageBitmap: () => bitmap };
        },
    };
}

describe('CanvasLandCoverRasterizer', () => {
    it('paints every kind in its own channel on black, even-odd fills and round strokes in order', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        const image = await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            shapes: [
                { type: 'fill', kind: 'scrub', rings: [[0, 0, 2, 0, 2, 2]] },
                { type: 'stroke', kind: 'glacier', width: 1.5, points: [0, 1, 3, 1], closed: false },
            ],
        });

        expect(image).toBe(canvas.bitmap);
        expect(calls).toEqual([
            'canvas 4x3',
            'fillRect 0,0,4,3 #000000',
            'beginPath',
            'moveTo 0,0',
            'lineTo 2,0',
            'lineTo 2,2',
            'closePath',
            'fill evenodd #ff0000',
            'beginPath',
            'moveTo 0,1',
            'lineTo 3,1',
            'stroke #0000ff 1.5 round',
        ]);
    });

    it('paints ground black over the shapes painted before, so the ground shows there', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            shapes: [
                { type: 'fill', kind: 'scrub', rings: [[0, 0, 2, 0, 2, 2]] },
                { type: 'stroke', kind: 'ground', width: 2, points: [0, 1, 3, 1], closed: false },
                { type: 'fill', kind: 'forest', rings: [[0, 0, 1, 0, 1, 1]] },
            ],
        });

        expect(calls.filter((call) => call.startsWith('fill ') || call.startsWith('stroke '))).toEqual([
            'fill evenodd #ff0000',
            'stroke #000000 2 round',
            'fill evenodd #00ff00',
        ]);
    });

    it('paints clipped shapes only inside the clip rings and closes closed strokes', async () => {
        const calls: string[] = [];
        const canvas = recordingCanvas(calls);

        await new CanvasLandCoverRasterizer(canvas.create).rasterize({
            width: 4,
            height: 3,
            shapes: [
                {
                    type: 'clip',
                    rings: [[0, 0, 2, 0, 2, 2]],
                    shapes: [{ type: 'stroke', kind: 'ground', width: 2, points: [0, 1, 3, 1, 3, 2], closed: true }],
                },
            ],
        });

        expect(calls.slice(2)).toEqual([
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
            'stroke #000000 2 round',
            'restore',
        ]);
    });
});
