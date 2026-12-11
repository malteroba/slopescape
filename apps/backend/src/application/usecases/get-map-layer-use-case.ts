import type { BlobCache } from '@/application/ports/blob-cache';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type OsmElement, type OsmSelector, matchesAnySelector } from '@/domain/osm-element';
import type { RegionLimits } from '@/domain/region-limits';

export interface MapLayerResult<F = unknown> {
    features: F[];
    attribution: string;
}

export interface GetMapLayerOptions {
    /** Lifetime of the OSM elements and of a layer's features in the cache. */
    cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Objects of a map layer in a region, built from OSM elements (FR-FEAT-004). One OSM query per box covers all
 * layers; its elements and each layer's features are cached per box. Concurrent requests share one load, so
 * the OSM source is asked once per box.
 */
export class GetMapLayerUseCase<Layers extends Record<string, MapLayerDefinition> = Record<string, MapLayerDefinition>> {
    /** Selectors of all layers, queried together. */
    private readonly selectors: readonly OsmSelector[];
    /** Changes when a layer's selectors change, so cached elements of an older query are not reused. */
    private readonly selectorsHash: string;
    private readonly inFlightFeatures = new Map<string, Promise<unknown[]>>();
    private readonly inFlightElements = new Map<string, Promise<OsmElement[]>>();

    constructor(
        private readonly layers: Layers,
        private readonly source: OsmElementSource,
        private readonly cache: BlobCache,
        private readonly limits: RegionLimits,
        private readonly options: GetMapLayerOptions = {}
    ) {
        this.selectors = uniqueSelectors(Object.values(layers).flatMap((layer) => layer.selectors));
        this.selectorsHash = fnv1a(JSON.stringify(this.selectors));
    }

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
        const cached = await this.readJson<unknown[]>(key);
        if (cached) return cached;
        const elements = await this.loadElements(bbox);
        const features = layer.toFeatures(
            elements.filter((element) => matchesAnySelector(element, layer.selectors)),
            bbox
        );
        await this.writeJson(key, features);
        return features;
    }

    private loadElements(bbox: BoundingBox): Promise<OsmElement[]> {
        const key = `osm/${this.selectorsHash}/${boxKey(bbox)}.json`;
        return shared(this.inFlightElements, key, async () => {
            const cached = await this.readJson<OsmElement[]>(key);
            if (cached) return cached;
            const elements = await this.source.fetch(bbox, this.selectors);
            await this.writeJson(key, elements);
            return elements;
        });
    }

    private async readJson<T>(key: string): Promise<T | undefined> {
        const cached = await this.cache.get(key);
        return cached && (JSON.parse(await cached.text()) as T);
    }

    private writeJson(key: string, value: unknown): Promise<void> {
        return this.cache.put(key, new TextEncoder().encode(JSON.stringify(value)), {
            ttlMs: this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
        });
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
