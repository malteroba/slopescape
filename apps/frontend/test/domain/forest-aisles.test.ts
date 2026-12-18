import { describe, expect, it } from 'vitest';
import type { Building } from '@/domain/building';
import { forestAisles } from '@/domain/forest-aisles';
import { LocalProjection } from '@/domain/local-projection';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import type { SkiFeature } from '@/domain/ski-feature';

const projection = new LocalProjection({ lon: 10, lat: 47 });
const line = [
    { lon: 10, lat: 47 },
    { lon: 10.001, lat: 47 },
];
const style = DEFAULT_RENDERING_STYLE;

describe('forestAisles', () => {
    it('cuts bands along lifts and line runs and fills run areas', () => {
        const features: SkiFeature[] = [
            { kind: 'lift', lines: [line] },
            { kind: 'run', uses: ['downhill'], isArea: false, lines: [line] },
            { kind: 'run', uses: [], isArea: true, lines: [[...line, { lon: 10.001, lat: 47.001 }]] },
        ];

        const aisles = forestAisles({ skiFeatures: features, buildings: [] }, projection, style);

        expect(aisles.map((aisle) => (aisle.type === 'band' ? aisle.halfWidthM : aisle.type))).toEqual([
            style.forest.liftClearingWidth / 2,
            style.runs.estimatedWidth / 2,
            'area',
        ]);
        const first = aisles[0]!;
        expect(first.type === 'band' && first.closed).toBe(false);
        expect(first.type === 'band' && first.line[1]!.x).toBeCloseTo(75.8, 0);
    });

    it('skips ski tours, hikes and runs through tunnels', () => {
        const features: SkiFeature[] = [
            { kind: 'run', uses: ['skitour'], isArea: false, lines: [line] },
            { kind: 'run', uses: ['hike', 'downhill'], isArea: false, lines: [line] },
            { kind: 'run', uses: ['downhill'], tunnel: true, isArea: false, lines: [line] },
        ];

        expect(forestAisles({ skiFeatures: features, buildings: [] }, projection, style)).toHaveLength(1);
    });

    it('skips lifts on the ground through tunnels, but not aerial lifts with a tunnel section', () => {
        const aisles = (liftType: string): number =>
            forestAisles({ skiFeatures: [{ kind: 'lift', liftType, tunnel: true, lines: [line] }], buildings: [] }, projection, style)
                .length;

        expect(aisles('funicular')).toBe(0);
        expect(aisles('gondola')).toBe(1);
    });

    it('clears buildings and a closed band around them', () => {
        const building: Building = { id: 'b', category: 'lift-station', shape: { type: 'point', position: { lon: 10, lat: 47 } } };

        const aisles = forestAisles({ skiFeatures: [], buildings: [building] }, projection, style);

        expect(aisles.map((aisle) => aisle.type)).toEqual(['area', 'band']);
        expect(aisles[1]).toMatchObject({ halfWidthM: style.forest.buildingClearing, closed: true });
    });
});
