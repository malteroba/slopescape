import { describe, expect, it } from 'vitest';
import type { LandCover, LandCoverStyle } from '@/domain/map-data/land-cover';
import type { ForestAisle } from '@/domain/map-features/forest-aisles';
import { landCoverDrawing, landCoverProjection } from '@/domain/map-features/land-cover-drawing';
import type { GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';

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

    it('maps coordinates north up and draws areas in a fixed order, bare ground as the ground below', () => {
        const landCover: LandCover = {
            attribution: '',
            features: [
                { id: 'a', type: 'area', kind: 'rock', rings: [square(10, 47, 0.005)] },
                { id: 'b', type: 'area', kind: 'forest', rings: [square(10, 47, 0.01)] },
            ],
        };

        const drawing = landCoverDrawing(landCover, bbox, style, 4096);

        const fills = drawing.shapes.flatMap((shape) => (shape.type === 'fill' ? [shape] : []));
        expect(fills.map((fill) => fill.color)).toEqual([style.colors.forest, 'ground']);
        const [x0, y0, x1, y1] = fills[0]!.rings[0]!;
        expect([x0, y0]).toEqual([0, drawing.height]);
        expect(x1).toBeCloseTo(drawing.width);
        expect(y1).toBeCloseTo(drawing.height);
    });

    it('leaves grassland, the lowest kind, to the ground colours', () => {
        const features: LandCover['features'] = [{ id: 'a', type: 'area', kind: 'grassland', rings: [square(10, 47, 0.005)] }];

        expect(landCoverDrawing({ attribution: '', features }, bbox, style, 4096).shapes).toEqual([]);
    });

    it('leaves water areas and waterways to the water layer', () => {
        const landCover: LandCover = {
            attribution: '',
            features: [
                { id: 'w', type: 'area', kind: 'water', rings: [square(10, 47, 0.005)] },
                {
                    id: 's',
                    type: 'line',
                    kind: 'stream',
                    line: [
                        { lon: 10, lat: 47.005 },
                        { lon: 10.01, lat: 47.005 },
                    ],
                },
            ],
        };

        expect(landCoverDrawing(landCover, bbox, style, 4096).shapes).toEqual([]);
    });

    describe('forest aisles', () => {
        const forestAndRock: LandCover = {
            attribution: '',
            features: [
                { id: 'f', type: 'area', kind: 'forest', rings: [square(10, 47, 0.005)] },
                { id: 'g', type: 'area', kind: 'forest', rings: [square(10.006, 47.006, 0.003)] },
                { id: 'r', type: 'area', kind: 'rock', rings: [square(10, 47, 0.001)] },
            ],
        };
        const projection = landCoverProjection(bbox);
        const local = (lon: number, lat: number): { x: number; z: number } => {
            const { x, z } = projection.toLocal({ lon, lat }, 0);
            return { x, z };
        };

        it('erases aisles to the ground inside the forests they cross, before rock', () => {
            const aisle: ForestAisle = { type: 'band', line: [local(10, 47.0025), local(10.004, 47.0025)], halfWidthM: 10, closed: false };

            const drawing = landCoverDrawing(forestAndRock, bbox, style, 4096, [aisle]);

            expect(drawing.shapes.map((shape) => (shape.type === 'fill' ? shape.color : shape.type))).toEqual([
                style.colors.forest,
                style.colors.forest,
                'clip',
                'ground',
            ]);
            const clip = drawing.shapes[2]!;
            if (clip.type !== 'clip') throw new Error('expected a clip');
            const fills = drawing.shapes.flatMap((shape) => (shape.type === 'fill' ? [shape] : []));
            expect(clip.rings).toEqual(fills[0]!.rings);
            const stroke = clip.shapes[0];
            if (stroke?.type !== 'stroke') throw new Error('expected a stroke');
            expect(stroke).toMatchObject({ color: 'ground', width: 10, closed: false });
            // 47.0025° lies a quarter of the box above its southern edge
            expect(stroke.points[1]).toBeCloseTo(drawing.height * 0.75, 0);
        });

        it('fills aisle areas and leaves drawings without aisles unclipped', () => {
            const area: ForestAisle = { type: 'area', rings: [[local(10.001, 47.001), local(10.002, 47.001), local(10.002, 47.002)]] };

            const withArea = landCoverDrawing(forestAndRock, bbox, style, 4096, [area]);
            const without = landCoverDrawing(forestAndRock, bbox, style, 4096);

            const clip = withArea.shapes.find((shape) => shape.type === 'clip');
            expect(clip?.type === 'clip' && clip.shapes).toEqual([{ type: 'fill', color: 'ground', rings: [expect.any(Array)] }]);
            expect(without.shapes.some((shape) => shape.type === 'clip')).toBe(false);
        });
    });
});
