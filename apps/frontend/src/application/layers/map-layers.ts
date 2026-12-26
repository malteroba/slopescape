import type { MapLayer } from '@/application/ports/map-layer';
import type { ViewerState } from '@/application/services/viewer-state';
import type { LabelCategory } from '@/domain/map-data/label-category';
import type { UnitSystem } from '@/domain/shared/units';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import { AvalancheBarrierLayer } from './avalanche-barrier-layer';
import { BuildingLayer } from './building-layer';
import { DamLayer } from './dam-layer';
import { ForestLayer } from './forest-layer';
import { LabelLayer } from './label-layer';
import { LiftLayer } from './lift-layer';
import { LiftTargetLayer } from './lift-target-layer';
import { MedicalLayer } from './medical-layer';
import { RestaurantLayer } from './restaurant-layer';
import { RoadLayer } from './road-layer';
import { RockLayer } from './rock-layer';
import { RunLayer } from './run-layer';
import { SkiServiceLayer } from './ski-service-layer';
import { StreamLayer } from './stream-layer';
import { TransportLayer } from './transport-layer';
import { TreeLayer } from './tree-layer';
import { WaterLayer } from './water-layer';

/**
 * All map layers; add further ones here. Later ones are drawn over earlier ones. They are built in parallel, started in
 * this order after the urgent ones (lifts, runs).
 */
export function mapLayers(
    style: RenderingStyle,
    state: Pick<ViewerState, 'labelCategories' | 'runCategories' | 'settings'>
): readonly MapLayer[] {
    const units = (): UnitSystem => state.settings.units;
    const shownLabels = (): ReadonlySet<LabelCategory> => state.labelCategories;
    return [
        new LiftLayer(style),
        new LabelLayer(style, shownLabels, units),
        new WaterLayer(style),
        new RoadLayer(style),
        new BuildingLayer(style),
        new DamLayer(style),
        new RestaurantLayer(style, shownLabels, units),
        new SkiServiceLayer(style, shownLabels, units),
        new MedicalLayer(style, shownLabels, units),
        new TransportLayer(style, shownLabels, units),
        new LiftTargetLayer(style, shownLabels, units),
        new ForestLayer(style),
        new RockLayer(style),
        new TreeLayer(style),
        new AvalancheBarrierLayer(style),
        new StreamLayer(style),
        new RunLayer(style, () => state.runCategories, units),
    ];
}
