import type { FeatureInfo } from '@/domain/feature-info';

/** Panel with the details of the selected lift, run or restaurant (FR-FEAT-008). */
export interface FeatureDetailsView {
    show(info: FeatureInfo): void;
    hide(): void;
}
