import type { UnitSystem } from '@/domain/shared/units';
import type { SkiAreaListQuery, SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';

/** The page listing the ski areas of the catalog, with filters and sorting (FR-SEARCH-015). */
export interface SkiAreaListView {
    /** Shows the page with these filters; the ski areas follow with `showAreas` the first time. */
    show(query: SkiAreaListQuery): void;
    showAreas(areas: readonly SkiAreaOverview[]): void;
    /** The ski areas could not be loaded. */
    showError(message: string): void;
    hide(): void;
    /** Shows the figures in these units from now on (FR-SET-004). */
    setUnits(units: UnitSystem): void;
}
