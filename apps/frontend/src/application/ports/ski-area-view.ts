import type { SkiArea, SkiAreaStatistics } from '@/domain/ski-area';

/** Shows which ski area is displayed: its name, key figures and the excerpt hint (FR-SEARCH-005, FR-SEARCH-013). */
export interface SkiAreaView {
    /** `undefined` when a region without ski area (default region, `?bbox=`) is shown. */
    showSkiArea(area: SkiArea | undefined): void;
    /** Figures computed from the loaded lifts and runs, filling in what the shown ski area's statistics lack. */
    showComputedStatistics(statistics: SkiAreaStatistics): void;
}
