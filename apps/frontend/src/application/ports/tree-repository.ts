import type { BBox } from '@/domain/geo';
import type { Trees } from '@/domain/tree';

export interface TreeRepository {
    /** Single trees and tree rows in the bounding box. */
    load(bbox: BBox): Promise<Trees>;
}
