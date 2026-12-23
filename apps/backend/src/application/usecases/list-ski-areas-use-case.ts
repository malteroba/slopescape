import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SkiArea } from '@/domain/ski-area';

export interface SkiAreaList {
    readonly items: SkiArea[];
    readonly catalogVersion: string;
}

/**
 * All downhill ski areas of the catalog with runs, for the list to filter and sort (FR-SEARCH-015). Those without any
 * known run (often sightseeing lifts, or places nobody has mapped) are only found by the search.
 */
export class ListSkiAreasUseCase {
    constructor(private readonly index: Pick<SkiAreaIndex, 'current'>) {}

    /** @throws CatalogNotReadyError before the first import. */
    execute(): SkiAreaList {
        const { entries, version } = this.index.current();
        const items = entries.map(({ area }) => area).filter((area) => area.activities.includes('downhill') && hasRuns(area));
        return { items, catalogVersion: version };
    }
}

/** Runs without a difficulty count too. */
const hasRuns = ({ statistics }: SkiArea): boolean => Object.values(statistics?.runLengthKm ?? {}).some((km) => km > 0);
