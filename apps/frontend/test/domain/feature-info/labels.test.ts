import { describe, expect, it } from 'vitest';
import { buildLabels } from '@/domain/feature-info/labels';
import type { Landmarks, Peak, Place } from '@/domain/map-data/landmark';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

// about 7.5 km × 11 km, rising from 1000 m in the west to 2000 m in the east
const bbox = { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 };
const size = 11;
const grid: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: Float32Array.from({ length: size * size }, (_, i) => 1000 + (i % size) * 100),
    minElevation: 1000,
    maxElevation: 2000,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = { peakTopFraction: 0.3, peakDominance: 1500 };

const peak = (id: string, position: GeoPoint, elevationM?: number, name: string | null = id): Peak => ({
    id,
    kind: 'peak',
    position,
    ...(name !== null && { name }),
    ...(elevationM !== undefined && { elevationM }),
});
const place = (id: string, kind: Place['kind']): Place => ({ id, kind, name: id, position: { lon: 9.82, lat: 47.25 } });
const landmarks = (peaks: Peak[], places: Place[] = []): Landmarks => ({ peaks, places, attribution: 'osm' });

describe('buildLabels (FR-FEAT-007)', () => {
    it('stands peaks on the terrain with their elevation as subtitle', () => {
        const [label] = buildLabels(landmarks([peak('Valluga', { lon: 9.89, lat: 47.25 }, 1950)]), model, style);

        expect(label).toMatchObject({ id: 'Valluga', kind: 'peak', title: 'Valluga', subtitle: '1950 m', priority: 1950 });
        expect(label!.position.y).toBeCloseTo(terrainHeightAt(model, label!.position.x, label!.position.z));
    });

    it('leaves out unnamed peaks, saddles, peaks outside the terrain and peaks below the top 30 % of the range', () => {
        const labels = buildLabels(
            landmarks([
                peak('unnamed', { lon: 9.89, lat: 47.25 }, 1950, null),
                { ...peak('Saddle', { lon: 9.89, lat: 47.22 }, 1900), kind: 'saddle' },
                peak('Outside', { lon: 10.2, lat: 47.25 }, 2500),
                peak('Valley hill', { lon: 9.82, lat: 47.25 }, 1650),
                peak('High', { lon: 9.89, lat: 47.22 }, 1750),
            ]),
            model,
            style
        );

        expect(labels.map((label) => label.id)).toEqual(['High']);
    });

    it('takes the terrain height for peaks without a mapped elevation', () => {
        const labels = buildLabels(
            landmarks([peak('East', { lon: 9.895, lat: 47.25 }), peak('West', { lon: 9.805, lat: 47.25 })]),
            model,
            style
        );

        expect(labels.map((label) => label.id)).toEqual(['East']);
        expect(labels[0]!.subtitle).toBeUndefined();
    });

    it('keeps only the highest named peak within the dominance distance', () => {
        const labels = buildLabels(
            landmarks([
                peak('Main', { lon: 9.89, lat: 47.25 }, 1980),
                // ≈ 750 m north: a foresummit
                peak('Foresummit', { lon: 9.89, lat: 47.2567 }, 1960),
                // ≈ 3.3 km south: its own peak
                peak('Neighbour', { lon: 9.89, lat: 47.22 }, 1900),
                // higher, but without a name: does not count
                peak('unnamed', { lon: 9.8905, lat: 47.25 }, 1999, null),
            ]),
            model,
            style
        );

        expect(labels.map((label) => label.id)).toEqual(['Main', 'Neighbour']);
    });

    it('labels cities, towns and villages, larger first and before peaks', () => {
        const labels = buildLabels(
            landmarks(
                [peak('Valluga', { lon: 9.89, lat: 47.25 }, 1950)],
                [place('Lech', 'village'), place('Zug', 'hamlet'), place('Bludenz', 'town'), place('Alpe', 'locality')]
            ),
            model,
            style
        );

        expect(labels.map((label) => label.id)).toEqual(['Bludenz', 'Lech', 'Valluga']);
        expect(labels[0]).toMatchObject({ kind: 'place', title: 'Bludenz' });
        // a pin by kind on every flag
        expect(labels.map((label) => label.icon)).toEqual(['town', 'village', 'peak']);
    });

    it('gives places the elevation without the channel of a river beside them (FR-TERRAIN-012)', () => {
        const depths = new Float32Array(grid.values.length).fill(3);
        const lowered = { ...grid, values: grid.values.map((value) => value - 3) };
        const carved = buildTerrainModel(lowered, new HypsometricPalette(), 1, depths);
        const village = landmarks([], [place('Lech', 'village')]);

        expect(buildLabels(village, carved, style)[0]!.subtitle).toBe(buildLabels(village, model, style)[0]!.subtitle);
    });

    it('gives places the terrain elevation at their node as subtitle', () => {
        const [label] = buildLabels(landmarks([], [place('Lech', 'village')]), model, style);

        const elevationM = label!.position.y / model.verticalExaggeration;
        expect(label!.subtitle).toBe(`${Math.round(elevationM)} m`);
        expect(label!.subtitle).toMatch(/^\d+ m$/);
    });
});
