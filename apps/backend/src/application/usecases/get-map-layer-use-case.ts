import type { BlobCache } from '@/application/ports/blob-cache';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type OsmElement, type OsmSelector, mergeElements, overlapsBox } from '@/domain/osm-element';
import type { RegionLimits } from '@/domain/region-limits';
import { type MapTileId, mapTileKey, tileBounds, tileRangeCovering, tilesIn } from '@/domain/web-mercator';

export interface MapLayerResult<F = unknown> {
    features: F[];
    attribution: string;
}

export interface GetMapLayerOptions {
    /** How long the raw OSM elements of a query stay cached (NFR-CACHE-002). */
    elementsCacheTtlMs?: number;
    /** How long a layer's features stay cached; afterwards they are rebuilt from the cached elements. */
    featuresCacheTtlMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Web Mercator zoom of the query grid: tiles of ~6.7 km × 6.7 km in the Alps (ADR-0019). */
export const OSM_QUERY_ZOOM = 12;
const DEFAULT_ELEMENTS_CACHE_TTL_MS = 365 * DAY_MS;
const DEFAULT_FEATURES_CACHE_TTL_MS = 14 * DAY_MS;

/**
 * Objects of a map layer in a region, built from OSM elements (FR-FEAT-004). Every layer queries its own
 * selectors (ADR-0016) per Web Mercator tile of a fixed zoom (ADR-0019), so overlapping regions share
 * cached queries; a layer's features are cached per region. Concurrent requests share one load, so the
 * OSM source is asked once per layer selectors and tile.
 */
export class GetMapLayerUseCase<Layers extends Record<string, MapLayerDefinition> = Record<string, MapLayerDefinition>> {
    private readonly inFlightFeatures = new Map<string, Promise<unknown[]>>();
    private readonly inFlightElements = new Map<string, Promise<OsmElement[]>>();

    constructor(
        private readonly layers: Layers,
        private readonly source: OsmElementSource,
        private readonly cache: BlobCache,
        private readonly limits: RegionLimits,
        private readonly options: GetMapLayerOptions = {}
    ) {}

    /**
     * @throws RegionTooLargeError if the box exceeds the region limits.
     * @throws LayerUnavailableError for unknown layers or if the source fails.
     */
    async execute<L extends keyof Layers & string>(
        layerId: L,
        bbox: BoundingBox
    ): Promise<MapLayerResult<Layers[L] extends MapLayerDefinition<infer F> ? F : never>> {
        this.limits.assertWithinLimits(bbox);
        const layer = this.layers[layerId];
        if (!layer) throw new LayerUnavailableError(`Unknown map layer "${layerId}".`);
        const key = `layers/${layerId}/${boxKey(bbox)}.json`;
        const features = await shared(this.inFlightFeatures, key, () => this.loadFeatures(key, layer, bbox));
        return { features: features as never[], attribution: this.source.attribution };
    }

    private async loadFeatures(key: string, layer: MapLayerDefinition, bbox: BoundingBox): Promise<unknown[]> {
        const cached = await this.readJson<unknown[]>(key, this.options.featuresCacheTtlMs ?? DEFAULT_FEATURES_CACHE_TTL_MS);
        if (cached) return cached;
        const selectors = uniqueSelectors(layer.selectors);
        const tiles = tilesIn(tileRangeCovering(bbox, OSM_QUERY_ZOOM));
        const batches = await Promise.all(tiles.map((tile) => this.loadElements(tile, selectors)));
        const elements = mergeElements(batches).filter((element) => overlapsBox(element, bbox));
        const features = layer.toFeatures(elements, bbox);
        await this.writeJson(key, features);
        return features;
    }

    /**
     * Elements of one query for one tile. The selectors hash is part of the key, so changed selectors
     * query again and layers with the same selectors share the query.
     */
    private loadElements(tile: MapTileId, selectors: readonly OsmSelector[]): Promise<OsmElement[]> {
        const key = `osm/${fnv1a(JSON.stringify(selectors))}/${mapTileKey(tile)}.json`;
        return shared(this.inFlightElements, key, async () => {
            const cached = await this.readJson<OsmElement[]>(key, this.options.elementsCacheTtlMs ?? DEFAULT_ELEMENTS_CACHE_TTL_MS);
            if (cached) return cached;
            const elements = await this.source.fetch(tileBounds(tile), selectors);
            await this.writeJson(key, elements);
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

/** Runs `load` once per key while it is pending; concurrent callers get the same promise. */
function shared<T>(inFlight: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
    let pending = inFlight.get(key);
    if (!pending) {
        pending = load().finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
    }
    return pending;
}

function uniqueSelectors(selectors: readonly OsmSelector[]): OsmSelector[] {
    const byKey = new Map(selectors.map((s) => [JSON.stringify([s.types, s.key, s.value]), s]));
    return [...byKey.values()];
}

const boxKey = (bbox: BoundingBox): string => [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');

/** 32-bit FNV-1a hash as hex; enough to tell query versions apart. */
function fnv1a(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}
