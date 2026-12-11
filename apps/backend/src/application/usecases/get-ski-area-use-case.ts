import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SkiAreaNotFoundError } from '@/domain/errors';
import type { SkiArea } from '@/domain/ski-area';

/** A ski area by its stable ID, e.g. for `?skiArea=` deep links (FR-SEARCH-006). */
export class GetSkiAreaUseCase {
    constructor(private readonly index: Pick<SkiAreaIndex, 'current'>) {}

    /**
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     */
    execute(id: string): SkiArea {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        return area;
    }
}
