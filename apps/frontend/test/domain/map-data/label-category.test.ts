import { describe, expect, it } from 'vitest';
import { withLabelCategories } from '@/domain/map-data/label-category';
import type { Landmarks } from '@/domain/map-data/landmark';

const landmarks: Landmarks = {
    peaks: [{ id: 'node/1', kind: 'peak', name: 'Valluga', position: { lon: 10.2, lat: 47.15 } }],
    places: [{ id: 'node/2', kind: 'village', name: 'Lech', position: { lon: 10.14, lat: 47.21 } }],
    attribution: 'osm',
};

describe('withLabelCategories', () => {
    it('keeps the landmarks of the shown categories only', () => {
        expect(withLabelCategories(landmarks, new Set(['peaks']))).toEqual({ ...landmarks, places: [] });
        expect(withLabelCategories(landmarks, new Set(['places']))).toEqual({ ...landmarks, peaks: [] });
        expect(withLabelCategories(landmarks, new Set(['peaks', 'places']))).toEqual(landmarks);
    });
});
