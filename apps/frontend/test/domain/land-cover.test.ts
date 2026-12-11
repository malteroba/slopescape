import { describe, expect, it } from 'vitest';
import type { GeoPoint } from '@/domain/geo';
import { type LandCover, type LandCoverStyle, landCoverDrawing } from '@/domain/land-cover';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';

const bbox = { minLon: 10, minLat: 47, maxLon: 10.01, maxLat: 47.01 };
const style: LandCoverStyle = { ...DEFAULT_RENDERING_STYLE.landCover, metresPerPixel: 2 };

const square = (minLon: number, minLat: number, size: number): GeoPoint[] => [
    { lon: minLon, lat: minLat },
    { lon: minLon + size, lat: minLat },
    { lon: minLon + size, lat: minLat + size },
    { lon: minLon, lat: minLat + size },
];

describe('landCoverDrawing', () => {
    it('sizes the image from the region in metres at the target resolution', () => {
        const drawing = landCoverDrawing({ features: [], attribution: '' }, bbox, style, 4096);

        // 0.01° is ~758 m east–west and ~1112 m north–south at 47°.
        expect(drawing.width).toBeCloseTo(379, -1);
        expect(drawing.height).toBeCloseTo(556, -1);
        expect(drawing.background).toBe(style.background);
    });

    it('coarsens the resolution to stay within the maximum size', () => {
        const drawing = landCoverDrawing({ features: [], attribution: '' }, bbox, style, 100);

        expect(drawing.height).toBe(100);
        expect(drawing.width).toBeLessThan(100);
    });

    it('maps coordinates north up and draws areas in a fixed order', () => {
        const landCover: LandCover = {
            attribution: '',
            features: [
                { id: 'a', type: 'area', kind: 'rock', rings: [square(10, 47, 0.005)] },
                { id: 'b', type: 'area', kind: 'forest', rings: [square(10, 47, 0.01)] },
            ],
        };

        const drawing = landCoverDrawing(landCover, bbox, style, 4096);

        expect(drawing.fills.map((fill) => fill.color)).toEqual([style.colors.forest, style.colors.rock]);
        const [x0, y0, x1, y1] = drawing.fills[0]!.rings[0]!;
        expect([x0, y0]).toEqual([0, drawing.height]);
        expect(x1).toBeCloseTo(drawing.width);
        expect(y1).toBeCloseTo(drawing.height);
    });

    it('strokes waterways in the water colour with a minimum width', () => {
        const line = [
            { lon: 10, lat: 47.005 },
            { lon: 10.01, lat: 47.005 },
        ];
        const landCover: LandCover = {
            attribution: '',
            features: [
                { id: 's', type: 'line', kind: 'stream', line },
                { id: 'r', type: 'line', kind: 'river', line },
            ],
        };

        const drawing = landCoverDrawing(landCover, bbox, { ...style, waterwayWidths: { river: 12, stream: 1 } }, 4096);

        expect(drawing.strokes.map((stroke) => [stroke.color, stroke.width])).toEqual([
            [style.colors.water, 6],
            [style.colors.water, 1.5],
        ]);
        expect(drawing.strokes[0]!.points[1]).toBeCloseTo(drawing.height / 2);
    });
});
