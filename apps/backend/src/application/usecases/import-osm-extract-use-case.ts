import type { BlobCache } from '@/application/ports/blob-cache';
import type { ElementSpool } from '@/application/ports/element-spool';
import type { Logger } from '@/application/ports/logger';
import type { OsmExtractSource } from '@/application/ports/osm-extract-source';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import { OSM_QUERY_ZOOM, OsmTileCache, type OsmTileQuery } from '@/application/services/osm-tile-cache';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type MapTileId, mapTileKey } from '@/domain/map-tile-id';
import { type OsmSelector, elementExtent, matchesAnySelector } from '@/domain/osm-element';
import { clipRouteToBox } from '@/domain/osm-geometry';
import { tileBounds, tileRangeCovering, tileRangeTouching, tilesIn } from '@/domain/web-mercator';

export interface ImportOsmExtractResult {
    extract: string;
    /** z12 tiles of ski areas completely inside the extract boundary. */
    tiles: number;
    /** Distinct selector sets of the map layers. */
    selectorSets: number;
    /** Elements read from the extract. */
    elements: number;
    /** Cache entries written (tiles × layers). */
    written: number;
}

const PROGRESS_EVERY_ELEMENTS = 500_000;

/**
 * Fills the OSM tile cache from a regional extract instead of Overpass (ADR-0020): for every z12 tile that
 * the region of a ski area in the catalog needs and that lies completely inside the extract boundary, and for
 * every map layer, it writes the same entry an Overpass query would have produced, empty ones included. Tiles
 * on the boundary are left to Overpass. Layers with the same selectors are spooled once.
 */
export class ImportOsmExtractUseCase {
    private readonly tiles: OsmTileCache;

    constructor(
        private readonly layers: Readonly<Record<string, MapLayerDefinition>>,
        private readonly source: OsmExtractSource,
        private readonly catalog: Pick<SkiAreaCatalog, 'load'>,
        private readonly spool: ElementSpool,
        cache: BlobCache,
        private readonly log: Logger
    ) {
        this.tiles = new OsmTileCache(cache);
    }

    /** @throws Error without a ski-area catalog: it decides which tiles are needed. */
    async execute(input: string): Promise<ImportOsmExtractResult> {
        const snapshot = await this.catalog.load();
        if (!snapshot) throw new Error('No ski-area catalog in the cache; import it first (npm run import:skidata).');
        const needed = new Map<string, MapTileId>();
        for (const { region } of snapshot.areas) {
            for (const tile of tilesIn(tileRangeCovering(region, OSM_QUERY_ZOOM))) needed.set(mapTileKey(tile), tile);
        }
        const extract = await this.source.open(input);
        const selectorSets = new Map<string, OsmSelector[]>();
        const queries = new Map<string, OsmTileQuery[]>();
        for (const layer of Object.values(this.layers)) {
            const hash = OsmTileCache.selectorsHash(layer.selectors);
            const selectors = OsmTileCache.normalize(layer.selectors);
            selectorSets.set(hash, selectors);
            queries.set(hash, [...(queries.get(hash) ?? []), { layerId: layer.id, selectors }]);
        }
        const layerCount = Object.keys(this.layers).length;
        const tiles = [...needed.values()].filter((tile) => extract.boundary.containsBox(tileBounds(tile)));
        const inside = new Set(tiles.map(mapTileKey));
        this.log.info(
            `Importing ${extract.name}: ${tiles.length} z12 tiles of ski areas inside the boundary, ${selectorSets.size} selector sets`,
            { extract: extract.name, tiles: tiles.length, selectorSets: selectorSets.size }
        );
        if (tiles.length === 0) {
            return { extract: extract.name, tiles: 0, selectorSets: selectorSets.size, elements: 0, written: 0 };
        }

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
                for (const tile of elementTiles) {
                    // a route only as far as it runs through the tile, as Overpass tiles are cached
                    const clipped = clipRouteToBox(element, tileBounds(tile));
                    if (clipped) await this.spool.append(bucket(hash, tile), clipped);
                }
            }
        }

        this.log.info(`Read ${elements} elements of ${extract.name}; writing ${tiles.length * layerCount} cache entries`, {
            elements,
        });
        let written = 0;
        let set = 0;
        for (const [hash, layerQueries] of queries) {
            const layers = layerQueries.map((q) => q.layerId).join(', ');
            this.log.info(`Writing ${tiles.length} tiles of ${layers} (${++set}/${selectorSets.size})`, { layers });
            for (const tile of tiles) {
                const tileElements = await this.spool.read(bucket(hash, tile));
                for (const query of layerQueries) {
                    await this.tiles.write(query, tile, tileElements);
                    written++;
                }
            }
        }
        await this.spool.clear();
        const result = { extract: extract.name, tiles: tiles.length, selectorSets: selectorSets.size, elements, written };
        this.log.info(`Imported ${extract.name}: ${elements} elements, ${written} cache entries written`, { ...result });
        return result;
    }
}

const bucket = (hash: string, tile: MapTileId): string => `${hash}/${mapTileKey(tile)}`;
