import type { GeoPolygon } from '@/domain/geo-polygon';
import type { OsmElement, OsmSelector } from '@/domain/osm-element';

/** A regional OSM extract (e.g. a Geofabrik `.osm.pbf`) together with the area it covers completely. */
export interface OsmExtract {
    /** For logs, e.g. the file name. */
    readonly name: string;
    /** Inside this boundary the extract holds all OSM data; outside it is cut off. */
    readonly boundary: GeoPolygon;
    /** Elements matching any selector, with geometry resolved like Overpass `out geom`. */
    elements(selectors: readonly OsmSelector[]): AsyncIterable<OsmElement>;
}

/** Opens OSM extracts by file path, URL or provider region name. */
export interface OsmExtractSource {
    /** @throws Error if the extract or its boundary cannot be found or downloaded. */
    open(input: string): Promise<OsmExtract>;
}
