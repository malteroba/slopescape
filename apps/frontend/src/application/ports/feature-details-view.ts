import type { FeatureInfo } from '@/domain/feature-info';

/** Panel with the details of the selected lift or run (FR-FEAT-008). */
export interface FeatureDetailsView {
    show(info: FeatureInfo): void;
    hide(): void;
}
