import type { UnitSystem } from '@/domain/shared/units';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import type { ComputedSkiAreaStatistics } from '@/domain/ski-areas/ski-area-figures';

/** Shows which ski area is displayed: its name, key figures and the excerpt hint (FR-SEARCH-005, FR-SEARCH-013). */
export interface SkiAreaView {
    /** `undefined` when a region without ski area (default region, `?bbox=`) is shown. */
    showSkiArea(area: SkiArea | undefined): void;
    /** Figures computed from the loaded lifts and runs, filling in what the shown ski area's statistics lack. */
    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void;
    /** Shows the figures in these units from now on (FR-SET-004). */
    setUnits(units: UnitSystem): void;
}
