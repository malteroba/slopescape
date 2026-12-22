import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SkiArea } from '@/domain/ski-area';

export interface SkiAreaList {
    readonly items: SkiArea[];
    readonly catalogVersion: string;
}

/** All downhill ski areas of the catalog, for the list to filter and sort (FR-SEARCH-015). */
export class ListSkiAreasUseCase {
    constructor(private readonly index: Pick<SkiAreaIndex, 'current'>) {}

    /** @throws CatalogNotReadyError before the first import. */
    execute(): SkiAreaList {
        const { entries, version } = this.index.current();
        return { items: entries.map(({ area }) => area).filter((area) => area.activities.includes('downhill')), catalogVersion: version };
    }
}
