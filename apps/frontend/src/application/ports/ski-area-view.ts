import type { SkiArea } from '@/domain/ski-area';
import type { ComputedSkiAreaStatistics } from '@/domain/ski-area-figures';

/** Shows which ski area is displayed: its name, key figures and the excerpt hint (FR-SEARCH-005, FR-SEARCH-013). */
export interface SkiAreaView {
    /** `undefined` when a region without ski area (default region, `?bbox=`) is shown. */
    showSkiArea(area: SkiArea | undefined): void;
    /** Figures computed from the loaded lifts and runs, filling in what the shown ski area's statistics lack. */
    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void;
}
