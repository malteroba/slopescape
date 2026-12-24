import type { RecentSkiAreaStore } from '@/application/ports/recent-ski-area-store';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

/** The ski areas shown last, most recent first, offered by the search before anything is typed (FR-SEARCH-011). */
export class ListRecentSkiAreasUseCase {
    constructor(private readonly store: Pick<RecentSkiAreaStore, 'load'>) {}

    execute(): SkiArea[] {
        return this.store.load();
    }
}
