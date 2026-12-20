import type { Attributions } from '@/domain/attributions';

export interface AttributionView {
    showAttributions(attributions: Attributions): void;
}
