import { z } from 'zod';
import { BoundingBox } from '@/domain/bounding-box';

/** `bbox=minLon,minLat,maxLon,maxLat` */
export const bboxQuerySchema = z
    .string()
    .transform((s) => s.split(',').map(Number))
    .pipe(z.tuple([z.number(), z.number(), z.number(), z.number()]));

export function toBoundingBox([minLon, minLat, maxLon, maxLat]: [number, number, number, number]): BoundingBox {
    return BoundingBox.create(minLon, minLat, maxLon, maxLat);
}
