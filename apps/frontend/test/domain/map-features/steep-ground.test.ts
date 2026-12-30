import { describe, expect, it } from 'vitest';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { ForestAisle, ForestClearings } from '@/domain/map-features/forest-aisles';
import { buildForest } from '@/domain/map-features/forest-canopy';
import { landCoverSurface } from '@/domain/map-features/land-cover-surface';
import { steepGround } from '@/domain/map-features/steep-ground';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE, landCoverSurfaceStyle } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const SIZE = 101;
const CELL_M = 10;
const bbox = {
    minLon: 10,
    maxLon: 10 + (SIZE * CELL_M) / (111_320 * Math.cos((47 * Math.PI) / 180)),
    minLat: 47 - (SIZE * CELL_M) / 2 / 111_320,
    maxLat: 47 + (SIZE * CELL_M) / 2 / 111_320,
};

/** Ground rising to the east with `slopeAt(x)` degrees, x in metres from the centre. */
function terrain(slopeAt: (x: number) => number, verticalExaggeration = 1): TerrainModel {
    const profile: number[] = [1000];
    for (let col = 1; col < SIZE; col++) {
        profile.push(profile[col - 1]! + CELL_M * Math.tan((slopeAt((col - SIZE / 2) * CELL_M) * Math.PI) / 180));
    }
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, k) => profile[k % SIZE]!);
    const grid: ElevationGrid = { bbox, width: SIZE, height: SIZE, values, minElevation: 1000, maxElevation: profile.at(-1)! };
    return buildTerrainModel(grid, new HypsometricPalette(), verticalExaggeration);
}

const wall = (x: number): number => (Math.abs(x) < 100 ? 60 : 20);
const xs = (aisles: readonly ForestAisle[]): number[] =>
    aisles.flatMap((aisle) => (aisle.type === 'area' ? aisle.rings.flat() : aisle.line)).map((point) => point.x);

const everywhere: LandCoverFeature = {
    id: 'way/1',
    type: 'area',
    kind: 'forest',
    rings: [
        [
            { lon: bbox.minLon, lat: bbox.minLat },
            { lon: bbox.maxLon, lat: bbox.minLat },
            { lon: bbox.maxLon, lat: bbox.maxLat },
            { lon: bbox.minLon, lat: bbox.maxLat },
        ],
    ],
};
const noClearings: ForestClearings = { skiFeatures: [], buildings: [], roads: [], water: [] };
const styleWith = (maxSlopeDegrees: number): typeof DEFAULT_RENDERING_STYLE => ({
    ...DEFAULT_RENDERING_STYLE,
    forest: { ...DEFAULT_RENDERING_STYLE.forest, maxSlopeDegrees },
});

describe('steepGround', () => {
    it('outlines the ground steeper than the limit up to the border of the region', () => {
        const steep = steepGround(terrain(wall), 45);

        expect(steep).toHaveLength(1);
        expect(Math.min(...xs(steep))).toBeGreaterThan(-130);
        expect(Math.min(...xs(steep))).toBeLessThan(-70);
        expect(Math.max(...xs(steep))).toBeGreaterThan(70);
        expect(Math.max(...xs(steep))).toBeLessThan(130);
        const z = steep.flatMap((aisle) => (aisle.type === 'area' ? aisle.rings.flat() : [])).map((point) => point.z);
        expect(Math.min(...z)).toBeLessThanOrEqual(-500);
        expect(Math.max(...z)).toBeGreaterThanOrEqual(500);
    });

    it('finds none on gentler ground, whatever the exaggeration of the view', () => {
        expect(
            steepGround(
                terrain(() => 40),
                45
            )
        ).toEqual([]);
        expect(
            steepGround(
                terrain(() => 40, 2),
                45
            )
        ).toEqual([]);
        expect(steepGround(terrain(wall), 90)).toEqual([]);
    });

    it('ignores small steep patches and small gentle ones in a steep face', () => {
        const slopes = new Float32Array(SIZE * SIZE).fill(20);
        // 30 m × 30 m
        const patch = (value: number): Float32Array => {
            const changed = slopes.slice();
            for (let j = 50; j < 53; j++) for (let i = 50; i < 53; i++) changed[j * SIZE + i] = value;
            return changed;
        };
        expect(steepGround(terrain(wall), 45, patch(60))).toEqual([]);

        slopes.fill(60);
        const [face] = steepGround(terrain(wall), 45, patch(20));
        expect(face?.type === 'area' && face.rings).toHaveLength(1);
    });
});

describe('forest on steep ground (FR-FEAT-005)', () => {
    it('has no canopy on faces steeper than maxSlopeDegrees', () => {
        const model = terrain(wall);
        const inWall = (maxSlopeDegrees: number): number => {
            const { positions } = buildForest([everywhere], noClearings, model, styleWith(maxSlopeDegrees));
            expect(positions.length).toBeGreaterThan(0);
            let count = 0;
            for (let k = 0; k < positions.length; k += 3) if (Math.abs(positions[k]!) < 60) count++;
            return count;
        };

        expect(inWall(90)).toBeGreaterThan(0);
        expect(inWall(45)).toBe(0);
    });

    it('is erased from the land-cover texture at the same place', () => {
        const model = terrain(wall);
        const { drawing } = landCoverSurface(
            {
                bbox,
                landCover: { features: [everywhere], attribution: '' },
                clearings: noClearings,
                cliffs: [],
                style: landCoverSurfaceStyle(DEFAULT_RENDERING_STYLE),
                aisleStyle: styleWith(45),
                maxSize: 1010,
            },
            model
        );
        const clip = drawing.shapes.find((shape) => shape.type === 'clip');
        const erased = clip?.type === 'clip' ? clip.shapes : [];

        expect(erased).toHaveLength(1);
        const paint = erased[0]!;
        const columns = paint.type === 'fill' ? paint.rings.flat().filter((_, k) => k % 2 === 0) : [];
        // the wall lies around the middle of the image
        const middle = (Math.min(...columns) + Math.max(...columns)) / 2;
        expect(Math.abs(middle / drawing.width - 0.5)).toBeLessThan(0.02);
        expect((Math.max(...columns) - Math.min(...columns)) / drawing.width).toBeCloseTo(0.2, 1);
    });
});
