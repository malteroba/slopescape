import type { RegionCatalog } from '@/application/ports/region-catalog';
import type { Region } from '@/domain/region';

export class GetRegionsUseCase {
    constructor(private readonly catalog: RegionCatalog) {}

    execute(): Promise<Region[]> {
        return this.catalog.list();
    }
}
