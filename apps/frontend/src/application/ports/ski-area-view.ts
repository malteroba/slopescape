import type { SkiArea } from '@/domain/ski-area';

/** Shows which ski area is displayed, including the excerpt hint (FR-SEARCH-005). */
export interface SkiAreaView {
    /** `undefined` when a region without ski area (default region, `?bbox=`) is shown. */
    showSkiArea(area: SkiArea | undefined): void;
}
