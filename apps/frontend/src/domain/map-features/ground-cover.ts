import { fillEvenOdd } from '@/domain/geometry/raster-fill';
import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { BBox, GeoPoint } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { markCliffs } from './cliff-ground';

/** Mapped bare ground that is part of the ground colours instead of the land-cover texture; later ones win. */
export const GROUND_COVER_KINDS = ['grassland', 'scree', 'rock'] as const;
export type GroundCoverKind = (typeof GROUND_COVER_KINDS)[number];

/** The mapped ground at every terrain sample: 0 = not mapped, `CLIFF_COVER`, else 1 + the index in `GROUND_COVER_KINDS`. */
export type GroundCover = Uint8Array;
/** Ground along a cliff (FR-FEAT-012); wins over the other kinds. */
export const CLIFF_COVER = GROUND_COVER_KINDS.length + 1;

export function isGroundCoverKind(kind: string): kind is GroundCoverKind {
    return (GROUND_COVER_KINDS as readonly string[]).includes(kind);
}

/** Rasterises the mapped grassland, scree, rock and cliffs onto the `width × height` terrain samples of the region. */
export function groundCover(
    features: readonly LandCoverFeature[],
    bbox: BBox,
    width: number,
    height: number,
    cliffs: readonly Cliff[] = []
): GroundCover {
    const cover = new Uint8Array(width * height);
    // the samples are the pixel centres of an image spanning the box, so sample (col, row) lies at exactly (col, row)
    const toGrid = ({ lon, lat }: GeoPoint): Point2 => ({
        x: ((lon - bbox.minLon) / (bbox.maxLon - bbox.minLon)) * width - 0.5,
        z: ((bbox.maxLat - lat) / (bbox.maxLat - bbox.minLat)) * height - 0.5,
    });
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
    markCliffs(cover, cliffs, bbox, width, height, CLIFF_COVER);
    return cover;
}
