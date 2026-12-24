import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { BBox, GeoPoint } from '@/domain/shared/geo';

/** Mapped bare ground that is part of the ground colours instead of the land-cover texture; later ones win. */
export const GROUND_COVER_KINDS = ['grassland', 'scree', 'rock'] as const;
export type GroundCoverKind = (typeof GROUND_COVER_KINDS)[number];

/** The mapped ground at every terrain sample: 0 = not mapped, else 1 + the index in `GROUND_COVER_KINDS`. */
export type GroundCover = Uint8Array;

export function isGroundCoverKind(kind: string): kind is GroundCoverKind {
    return (GROUND_COVER_KINDS as readonly string[]).includes(kind);
}

/** Rasterises the mapped grassland, scree and rock onto the `width × height` terrain samples of the region. */
export function groundCover(features: readonly LandCoverFeature[], bbox: BBox, width: number, height: number): GroundCover {
    const cover = new Uint8Array(width * height);
    // the samples are the pixel centres of an image spanning the box, so sample (col, row) lies at exactly (col, row)
    const toGrid = ({ lon, lat }: GeoPoint): [number, number] => [
        ((lon - bbox.minLon) / (bbox.maxLon - bbox.minLon)) * width - 0.5,
        ((bbox.maxLat - lat) / (bbox.maxLat - bbox.minLat)) * height - 0.5,
    ];
    GROUND_COVER_KINDS.forEach((kind, index) => {
        for (const feature of features) {
            if (feature.type !== 'area' || feature.kind !== kind) continue;
            fillEvenOdd(
                cover,
                width,
                height,
                feature.rings.map((ring) => ring.map(toGrid)),
                index + 1
            );
        }
    });
    return cover;
}

function fillEvenOdd(target: Uint8Array, width: number, height: number, rings: [number, number][][], value: number): void {
    const crossings = new Map<number, number[]>();
    for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
            const [x0, y0] = ring[i]!;
            const [x1, y1] = ring[(i + 1) % ring.length]!;
            // half-open in y, so that a corner between two edges counts once
            const from = Math.max(0, Math.ceil(Math.min(y0, y1)));
            const to = Math.min(height, Math.ceil(Math.max(y0, y1)));
            for (let row = from; row < to; row++) {
                const x = x0 + ((row - y0) / (y1 - y0)) * (x1 - x0);
                const xs = crossings.get(row);
                if (xs) xs.push(x);
                else crossings.set(row, [x]);
            }
        }
    }
    for (const [row, xs] of crossings) {
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const from = Math.max(0, Math.ceil(xs[k]!));
            const to = Math.min(width, Math.ceil(xs[k + 1]!));
            if (from < to) target.fill(value, row * width + from, row * width + to);
        }
    }
}
