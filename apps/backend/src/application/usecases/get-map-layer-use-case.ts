import type { BlobCache } from '@/application/ports/blob-cache';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import { OSM_QUERY_ZOOM, OsmTileCache, type OsmTileQuery } from '@/application/services/osm-tile-cache';
import { shared } from '@/application/services/shared-load';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type MapTileId } from '@/domain/map-tile-id';
import { type OsmElement, mergeElements, overlapsBox } from '@/domain/osm-element';
import { clipRouteToBox } from '@/domain/osm-geometry';
import type { RegionLimits } from '@/domain/region-limits';
import { tileBounds, tileRangeCovering, tilesIn } from '@/domain/web-mercator';

export interface MapLayerResult<F = unknown> {
    features: F[];
    attribution: string;
}

export interface GetMapLayerOptions {
    /** How long the raw OSM elements of a query stay cached (NFR-CACHE-002). */
    elementsCacheTtlMs?: number;
    /** How long a layer's features stay cached, unless its version changes; afterwards they are rebuilt from the cached elements. */
    featuresCacheTtlMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_ELEMENTS_CACHE_TTL_MS = 365 * DAY_MS;
const DEFAULT_FEATURES_CACHE_TTL_MS = 14 * DAY_MS;

/**
 * Objects of a map layer in a region, built from OSM elements (FR-FEAT-004). Every layer queries its own
 * selectors (ADR-0016) per Web Mercator tile of a fixed zoom (ADR-0019), so overlapping regions share
 * cached queries; a layer's features are cached per region. Concurrent requests share one load, so the
 * OSM source is asked once per layer and tile.
 */
export class GetMapLayerUseCase<Layers extends Record<string, MapLayerDefinition> = Record<string, MapLayerDefinition>> {
    private readonly inFlightFeatures = new Map<string, Promise<unknown[]>>();
    private readonly inFlightElements = new Map<string, Promise<OsmElement[]>>();
    private readonly tiles: OsmTileCache;

    constructor(
        private readonly layers: Layers,
        private readonly source: OsmElementSource,
        private readonly cache: BlobCache,
        private readonly limits: RegionLimits,
        private readonly options: GetMapLayerOptions = {}
    ) {
        this.tiles = new OsmTileCache(cache);
    }

    /**
     * With `refresh`, the OSM source is asked again whatever is cached. A tile is replaced once its answer is there, the
     * features once all tiles are, so a failing source leaves the old features.
     *
     * @throws RegionTooLargeError if the box exceeds the region limits.
     * @throws LayerUnavailableError for unknown layers or if the source fails.
     */
    async execute<L extends keyof Layers & string>(
        layerId: L,
        bbox: BoundingBox,
        { refresh = false }: { refresh?: boolean } = {}
    ): Promise<MapLayerResult<Layers[L] extends MapLayerDefinition<infer F> ? F : never>> {
        this.limits.assertWithinLimits(bbox);
        const layer = this.layers[layerId];
        if (!layer) throw new LayerUnavailableError(`Unknown map layer "${layerId}".`);
        // the version is part of the key, so features of another version are built again
        const key = `layers/${layerId}-v${layer.version}/${boxKey(bbox)}.json`;
        const features = await shared(this.inFlightFeatures, inFlightKey(key, refresh), () => this.loadFeatures(key, layer, bbox, refresh));
        return { features: features as never[], attribution: this.source.attribution };
    }

    private async loadFeatures(key: string, layer: MapLayerDefinition, bbox: BoundingBox, refresh: boolean): Promise<unknown[]> {
        const cached = refresh
            ? undefined
            : await this.readJson<unknown[]>(key, this.options.featuresCacheTtlMs ?? DEFAULT_FEATURES_CACHE_TTL_MS);
        if (cached) return cached;
        const query = { layerId: layer.id, selectors: OsmTileCache.normalize(layer.selectors) };
        const tiles = tilesIn(tileRangeCovering(bbox, OSM_QUERY_ZOOM));
        const batches = await Promise.all(tiles.map((tile) => this.loadElements(tile, query, refresh)));
        const elements = mergeElements(batches).filter((element) => overlapsBox(element, bbox));
        const features = layer.toFeatures(elements, bbox);
        await this.writeJson(key, features);
        return features;
    }

    /**
     * Elements of one layer query for one tile. The selectors hash is part of the key, so changed
     * selectors query again (ADR-0027).
     */
    private loadElements(tile: MapTileId, query: OsmTileQuery, refresh: boolean): Promise<OsmElement[]> {
        return shared(this.inFlightElements, inFlightKey(OsmTileCache.key(query, tile), refresh), async () => {
            const cached = refresh
                ? undefined
                : await this.tiles.read(query, tile, this.options.elementsCacheTtlMs ?? DEFAULT_ELEMENTS_CACHE_TTL_MS);
            if (cached) return cached;
            const bounds = tileBounds(tile);
            // routes are kept only as far as they run through the tile, like the extract import writes them
            const elements = (await this.source.fetch(bounds, query.selectors)).flatMap((element) => clipRouteToBox(element, bounds) ?? []);
            await this.tiles.write(query, tile, elements);
            return elements;
        });
    }

    private async readJson<T>(key: string, maxAgeMs: number): Promise<T | undefined> {
        const cached = await this.cache.get(key, { maxAgeMs });
        return cached && (JSON.parse(await cached.text()) as T);
    }

    private writeJson(key: string, value: unknown): Promise<void> {
        return this.cache.put(key, new TextEncoder().encode(JSON.stringify(value)));
    }
}

/** A refresh does not join a normal load, which may be answered from the cache. */
const inFlightKey = (key: string, refresh: boolean): string => (refresh ? `refresh:${key}` : key);

const boxKey = (bbox: BoundingBox): string => [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');
