import type { MapLayer } from '@/application/ports/map-layer';
import type { ViewerState } from '@/application/services/viewer-state';
import { LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import type { UnitSystem } from '@/domain/shared/units';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import { LabelLayer } from './label-layer';
import { LiftTargetLayer } from './lift-target-layer';
import { MedicalLayer } from './medical-layer';
import { RestaurantLayer } from './restaurant-layer';
import { RunTargetLayer } from './run-target-layer';
import { SkiServiceLayer } from './ski-service-layer';
import { TransportLayer } from './transport-layer';

/**
 * What the search on the map finds (FR-SEARCH-021): the layers with names, with every category whatever the layer panel
 * shows, and all named peaks, also those that get no flag because a higher one is near. They are only built, never shown.
 */
export function searchLayers(style: RenderingStyle, state: Pick<ViewerState, 'settings'>): readonly MapLayer[] {
    const units = (): UnitSystem => state.settings.units;
    const all: ReadonlySet<LabelCategory> = new Set(LABEL_CATEGORIES);
    const allLabels = (): ReadonlySet<LabelCategory> => all;
    return [
        new LiftTargetLayer(style, allLabels, units),
        new RunTargetLayer(style, units),
        new LabelLayer({ labels: { ...style.labels, peakTopFraction: 1, peakDominance: 0 } }, allLabels, units),
        new RestaurantLayer(style, allLabels, units),
        new SkiServiceLayer(style, allLabels, units),
        new MedicalLayer(style, allLabels, units),
        new TransportLayer(style, allLabels, units),
    ];
}
