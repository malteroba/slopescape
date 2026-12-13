import type { BlobCache } from '@/application/ports/blob-cache';
import type { ElementSpool } from '@/application/ports/element-spool';
import type { Logger } from '@/application/ports/logger';
import type { OsmExtractSource } from '@/application/ports/osm-extract-source';
import { OSM_QUERY_ZOOM, OsmTileCache } from '@/application/services/osm-tile-cache';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type OsmSelector, elementExtent, matchesAnySelector } from '@/domain/osm-element';
import { type MapTileId, mapTileKey, tileBounds, tileRangeTouching, tilesIn } from '@/domain/web-mercator';

export interface ImportOsmExtractResult {
    extract: string;
    /** z12 tiles completely inside the extract boundary. */
    tiles: number;
    /** Distinct selector sets of the map layers. */
    selectorSets: number;
    /** Elements read from the extract. */
    elements: number;
    /** Cache entries written (tiles × selector sets). */
    written: number;
}

const PROGRESS_EVERY_ELEMENTS = 500_000;

/**
 * Fills the OSM tile cache from a regional extract instead of Overpass (ADR-0020): for every z12 tile
 * completely inside the extract boundary and every map layer's selector set it writes the same entry
 * an Overpass query would have produced, empty ones included. Tiles on the boundary are left to Overpass.
 */
export class ImportOsmExtractUseCase {
    private readonly tiles: OsmTileCache;

    constructor(
        private readonly layers: Readonly<Record<string, MapLayerDefinition>>,
        private readonly source: OsmExtractSource,
        private readonly spool: ElementSpool,
        cache: BlobCache,
        private readonly log: Logger
    ) {
        this.tiles = new OsmTileCache(cache);
    }

    async execute(input: string): Promise<ImportOsmExtractResult> {
        const extract = await this.source.open(input);
        const selectorSets = new Map<string, OsmSelector[]>();
        const layerIds = new Map<string, string[]>();
        for (const layer of Object.values(this.layers)) {
            const hash = OsmTileCache.selectorsHash(layer.selectors);
            selectorSets.set(hash, OsmTileCache.normalize(layer.selectors));
            layerIds.set(hash, [...(layerIds.get(hash) ?? []), layer.id]);
        }
        const tiles = tilesIn(tileRangeTouching(extract.boundary.extent, OSM_QUERY_ZOOM)).filter((tile) =>
            extract.boundary.containsBox(tileBounds(tile))
        );
        const inside = new Set(tiles.map(mapTileKey));
        this.log.info(`Importing ${extract.name}: ${tiles.length} z12 tiles inside the boundary, ${selectorSets.size} selector sets`, {
            extract: extract.name,
            tiles: tiles.length,
            selectorSets: selectorSets.size,
        });

        await this.spool.clear();
        let elements = 0;
        for await (const element of extract.elements(OsmTileCache.normalize([...selectorSets.values()].flat()))) {
            if (++elements % PROGRESS_EVERY_ELEMENTS === 0) this.log.info(`Read ${elements} elements of ${extract.name}`, { elements });
            const extent = elementExtent(element);
            if (!extent) continue;
            const elementTiles = tilesIn(tileRangeTouching(extent, OSM_QUERY_ZOOM)).filter((tile) => inside.has(mapTileKey(tile)));
            if (elementTiles.length === 0) continue;
            for (const [hash, selectors] of selectorSets) {
                if (!matchesAnySelector(element, selectors)) continue;
                for (const tile of elementTiles) await this.spool.append(bucket(hash, tile), element);
            }
        }

        this.log.info(`Read ${elements} elements of ${extract.name}; writing ${tiles.length * selectorSets.size} cache entries`, {
            elements,
        });
        let written = 0;
        let set = 0;
        for (const [hash, selectors] of selectorSets) {
            const layers = (layerIds.get(hash) ?? []).join(', ');
            this.log.info(`Writing ${tiles.length} tiles of ${layers} (${++set}/${selectorSets.size})`, { layers });
            for (const tile of tiles) {
                await this.tiles.write(selectors, tile, await this.spool.read(bucket(hash, tile)));
                written++;
            }
        }
        await this.spool.clear();
        const result = { extract: extract.name, tiles: tiles.length, selectorSets: selectorSets.size, elements, written };
        this.log.info(`Imported ${extract.name}: ${elements} elements, ${written} cache entries written`, { ...result });
        return result;
    }
}

const bucket = (hash: string, tile: MapTileId): string => `${hash}/${mapTileKey(tile)}`;
