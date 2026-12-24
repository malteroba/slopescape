import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { Building } from '@/domain/map-data/building';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { Road } from '@/domain/map-data/road';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { type ForestClearings, forestAisles } from '@/domain/map-features/forest-aisles';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';

const projection = new LocalProjection({ lon: 10, lat: 47 });
const line = [
    { lon: 10, lat: 47 },
    { lon: 10.001, lat: 47 },
];
const style = DEFAULT_RENDERING_STYLE;
const noClearings: ForestClearings = { skiFeatures: [], buildings: [], roads: [], water: [] };

describe('forestAisles', () => {
    it('cuts bands along lifts and line runs and fills run areas', () => {
        const features: SkiFeature[] = [
            { kind: 'lift', lines: [line] },
            { kind: 'run', uses: ['downhill'], isArea: false, lines: [line] },
            { kind: 'run', uses: [], isArea: true, lines: [[...line, { lon: 10.001, lat: 47.001 }]] },
        ];

        const aisles = forestAisles({ ...noClearings, skiFeatures: features }, projection, style);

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

        expect(forestAisles({ ...noClearings, skiFeatures: features }, projection, style)).toHaveLength(1);
    });

    it('skips lifts on the ground through tunnels, but not aerial lifts with a tunnel section', () => {
        const aisles = (liftType: string): number =>
            forestAisles({ ...noClearings, skiFeatures: [{ kind: 'lift', liftType, tunnel: true, lines: [line] }] }, projection, style)
                .length;

        expect(aisles('funicular')).toBe(0);
        expect(aisles('gondola')).toBe(1);
    });

    it('clears buildings and a closed band around them', () => {
        const building: Building = { id: 'b', category: 'lift-station', shape: { type: 'point', position: { lon: 10, lat: 47 } } };

        const aisles = forestAisles({ ...noClearings, buildings: [building] }, projection, style);

        expect(aisles.map((aisle) => aisle.type)).toEqual(['area', 'band']);
        expect(aisles[1]).toMatchObject({ halfWidthM: style.forest.buildingClearing, closed: true });
    });

    it('cuts bands along roads by their class width', () => {
        const roads: Road[] = [
            { id: 'way/1', roadClass: 'primary', line },
            { id: 'way/2', roadClass: 'service', line },
        ];

        const aisles = forestAisles({ ...noClearings, roads }, projection, style);

        expect(aisles.map((aisle) => aisle.type === 'band' && aisle.halfWidthM)).toEqual([
            style.roads.widths.primary / 2 + style.forest.wayClearing,
            style.roads.widths.service / 2 + style.forest.wayClearing,
        ]);
    });

    it('cuts bands along rivers and fills water areas, but not streams and other land cover', () => {
        const water: LandCoverFeature[] = [
            { id: 'way/1', type: 'line', kind: 'river', line },
            { id: 'way/2', type: 'line', kind: 'stream', line },
            { id: 'way/3', type: 'area', kind: 'water', rings: [[...line, { lon: 10.001, lat: 47.001 }]] },
            { id: 'way/4', type: 'area', kind: 'scrub', rings: [[...line, { lon: 10.001, lat: 47.001 }]] },
        ];

        const aisles = forestAisles({ ...noClearings, water }, projection, style);

        expect(aisles.map((aisle) => (aisle.type === 'band' ? aisle.halfWidthM : aisle.type))).toEqual([
            style.water.riverWidth / 2 + style.forest.wayClearing,
            'area',
        ]);
    });
});
