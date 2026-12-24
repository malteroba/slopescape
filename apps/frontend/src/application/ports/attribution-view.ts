import type { Attributions } from '@/domain/legal/attributions';

export interface AttributionView {
    showAttributions(attributions: Attributions): void;
}
