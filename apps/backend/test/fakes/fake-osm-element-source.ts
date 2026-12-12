import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import { type OsmElement, type OsmSelector, matchesAnySelector, overlapsBox } from '@/domain/osm-element';

/** Answers like Overpass: only the elements in the box matching a selector of the query. */
export class FakeOsmElementSource implements OsmElementSource {
    readonly attribution = '© OpenStreetMap contributors (ODbL)';
    readonly calls: { bbox: BoundingBox; selectors: readonly OsmSelector[] }[] = [];
    failing = false;

    constructor(public elements: OsmElement[] = []) {}

    async fetch(bbox: BoundingBox, selectors: readonly OsmSelector[]): Promise<OsmElement[]> {
        this.calls.push({ bbox, selectors });
        if (this.failing) throw new LayerUnavailableError('Overpass down');
        return this.elements.filter((element) => overlapsBox(element, bbox) && matchesAnySelector(element, selectors));
    }
}

/** A closed square way around `[lon, lat]` with ~`sizeDeg` edge length. */
export function squareWay(id: number, tags: Record<string, string>, [lon, lat]: [number, number], sizeDeg = 0.0002): OsmElement {
    const h = sizeDeg / 2;
    return {
        type: 'way',
        id,
        tags,
        geometry: [
            [lon - h, lat - h],
            [lon + h, lat - h],
            [lon + h, lat + h],
            [lon - h, lat + h],
            [lon - h, lat - h],
        ],
    };
}
