import type { FeatureDetailsView } from '@/application/ports/feature-details-view';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { MapSearchIndex } from '@/application/services/map-search-index';
import type { MapSearchEntry } from '@/domain/map-search/map-search';

/**
 * Shows a result of the search on the map (FR-SEARCH-023): flies to it and selects it, also while the layer panel hides its
 * kind. Peaks and places have no details, only their flag.
 */
export class ShowFoundPlaceUseCase {
    constructor(
        private readonly deps: {
            renderer: Pick<SceneRenderer, 'showFoundPlace'>;
            details: Pick<FeatureDetailsView, 'show' | 'hide'>;
            index: Pick<MapSearchIndex, 'entries'>;
        }
    ) {}

    execute({ found }: MapSearchEntry): void {
        const { renderer, details, index } = this.deps;
        // the panel of a bus stop leads to the other stops of its lines, which may be hidden too
        const others = index.entries().flatMap((entry) => (entry.found.kind === 'feature' ? [entry.found.target] : []));
        renderer.showFoundPlace(found, others);
        if (found.kind === 'feature') details.show(found.target.info, found.distanceM);
        else details.hide();
    }
}
