import { describe, expect, it } from 'vitest';
import type { LandCoverAreaKind, LandCoverFeature } from '@/domain/map-data/land-cover';
import { CLIFF_COVER, GROUND_COVER_KINDS, groundCover } from '@/domain/map-features/ground-cover';
import type { GeoPoint } from '@/domain/shared/geo';

const bbox = { minLon: 10, minLat: 47, maxLon: 10.6, maxLat: 47.4 };
/** Corners in samples of the 6 × 4 grid (0.1° each), from the north-west corner of the box. */
const box = (west: number, north: number, east: number, south: number): GeoPoint[] =>
    [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
    ].map(([x, y]) => ({ lon: 10 + x! / 10, lat: 47.4 - y! / 10 }));
const area = (kind: LandCoverAreaKind, ...rings: GeoPoint[][]): LandCoverFeature => ({ id: kind, type: 'area', kind, rings });
const rows = (features: LandCoverFeature[]): string[] => {
    const cover = groundCover(features, bbox, 6, 4);
    return Array.from({ length: 4 }, (_, row) => Array.from(cover.subarray(row * 6, row * 6 + 6)).join(''));
};
const [grassland, scree, rock] = GROUND_COVER_KINDS.map((_, i) => i + 1);

describe('groundCover (FR-FEAT-009)', () => {
    it('marks the samples whose centre lies in an area, north up', () => {
        expect(rows([area('rock', box(1, 0, 3, 2))])).toEqual([`0${rock}${rock}000`, `0${rock}${rock}000`, '000000', '000000']);
    });

    it('leaves holes out and clips areas to the region', () => {
        expect(rows([area('scree', box(-5, -5, 4, 9), box(1, 1, 3, 3))])).toEqual([
            `${scree}${scree}${scree}${scree}00`,
            `${scree}00${scree}00`,
            `${scree}00${scree}00`,
            `${scree}${scree}${scree}${scree}00`,
        ]);
    });

    it('puts rock over scree over grassland, whatever the order, and ignores other kinds', () => {
        const features = [
            area('rock', box(4, 0, 6, 4)),
            area('scree', box(2, 0, 6, 4)),
            area('grassland', box(0, 0, 6, 4)),
            area('forest', box(0, 0, 6, 4)),
        ];
        expect(rows(features)[0]).toBe(`${grassland}${grassland}${scree}${scree}${rock}${rock}`);
    });

    it('puts the ground along cliffs over the other kinds (FR-FEAT-012)', () => {
        // eastward between the second and the third row: the lower side is the third
        const cliff = {
            id: 'way/1',
            line: [
                { lon: 10.1, lat: 47.2 },
                { lon: 10.5, lat: 47.2 },
            ],
        };
        const cover = groundCover([area('rock', box(0, 0, 6, 4))], bbox, 6, 4, [cliff]);

        expect(cover[2 * 6 + 2]).toBe(CLIFF_COVER);
        expect(cover[0]).toBe(rock);
    });
});
