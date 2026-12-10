import type { RegionCatalog } from '@/application/ports/region-catalog';
import { BoundingBox } from '@/domain/bounding-box';
import type { Region } from '@/domain/region';

export const DAMUELS_MELLAU: Region = {
    id: 'damuels-mellau',
    name: 'Damüls-Mellau',
    bbox: BoundingBox.create(9.835, 47.255, 9.935, 47.36),
};

export class StaticRegionCatalog implements RegionCatalog {
    constructor(private readonly regions: readonly Region[] = [DAMUELS_MELLAU]) {}

    async list(): Promise<Region[]> {
        return [...this.regions];
    }
}
