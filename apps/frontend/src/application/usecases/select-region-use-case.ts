import type { BBox } from '@/domain/geo';

export interface SelectRegionUseCase {
    selectRegion(bbox: BBox): Promise<void>;
}
