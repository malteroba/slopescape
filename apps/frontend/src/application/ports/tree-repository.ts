import type { Trees } from '@/domain/map-data/tree';
import type { BBox } from '@/domain/shared/geo';

export interface TreeRepository {
    /** Single trees and tree rows in the bounding box. */
    load(bbox: BBox): Promise<Trees>;
}
