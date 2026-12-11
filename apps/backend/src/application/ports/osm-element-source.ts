import type { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement, OsmSelector } from '@/domain/osm-element';

/** OpenStreetMap elements with resolved geometry, e.g. from the Overpass API. */
export interface OsmElementSource {
    readonly attribution: string;
    /**
     * Elements matching any selector that intersect the box.
     * @throws LayerUnavailableError if the source cannot be queried.
     */
    fetch(bbox: BoundingBox, selectors: readonly OsmSelector[]): Promise<OsmElement[]>;
}
