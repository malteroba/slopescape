import type { FeatureInfo } from '@/domain/feature-info';

/** Panel with the details of the selected lift, run or restaurant (FR-FEAT-008). */
export interface FeatureDetailsView {
    show(info: FeatureInfo): void;
    /** The panel of a bus line at the stop `info` (FR-FEAT-020); the stop's panel if it has no such line. */
    showBusLine(info: FeatureInfo, lineId: string): void;
    hide(): void;
}
