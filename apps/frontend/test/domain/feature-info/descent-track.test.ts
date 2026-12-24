import { describe, expect, it } from 'vitest';
import { type TrackPoint, distanceOnTrack, positionOnTrack } from '@/domain/feature-info/descent-track';

const track: TrackPoint[] = [
    { position: { x: 0, y: 200, z: 0 }, distanceM: 0 },
    { position: { x: 100, y: 150, z: 0 }, distanceM: 110 },
    { position: { x: 100, y: 100, z: 200 }, distanceM: 310 },
];

describe('positionOnTrack (FR-FEAT-021)', () => {
    it('lies between the points by distance and ends at the ends', () => {
        expect(positionOnTrack(track, 55)).toEqual({ x: 50, y: 175, z: 0 });
        expect(positionOnTrack(track, 210)).toEqual({ x: 100, y: 125, z: 100 });
        expect(positionOnTrack(track, -1)).toEqual(track[0]!.position);
        expect(positionOnTrack(track, 999)).toEqual(track[2]!.position);
    });
});

describe('distanceOnTrack (FR-FEAT-021)', () => {
    it('is the way back from a place', () => {
        for (const distanceM of [0, 55, 210, 310]) {
            expect(distanceOnTrack(track, positionOnTrack(track, distanceM))).toBeCloseTo(distanceM);
        }
    });

    it('is undefined beside the track, e.g. on another branch of the run', () => {
        expect(distanceOnTrack(track, { x: 50, y: 175, z: 3 })).toBeCloseTo(55);
        expect(distanceOnTrack(track, { x: 50, y: 175, z: 30 })).toBeUndefined();
    });
});
