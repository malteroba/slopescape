import type { BlobCache } from '@/application/ports/blob-cache';
import type { OsmElementSource } from '@/application/ports/osm-element-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import type { RegionLimits } from '@/domain/region-limits';

export interface MapLayerResult<F = unknown> {
    features: F[];
    attribution: string;
}

export interface GetMapLayerOptions {
    /** Lifetime of a layer's features in the cache. */
    cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** Objects of a map layer in a region, built from OSM elements and cached per box (FR-FEAT-004). */
export class GetMapLayerUseCase<Layers extends Record<string, MapLayerDefinition> = Record<string, MapLayerDefinition>> {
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
        const key = cacheKey(layerId, bbox);
        const cached = await this.cache.get(key);
        let features: unknown[];
        if (cached) {
            features = JSON.parse(await cached.text()) as unknown[];
        } else {
            features = layer.toFeatures(await this.source.fetch(bbox, layer.selectors), bbox);
            await this.cache.put(key, new TextEncoder().encode(JSON.stringify(features)), {
                ttlMs: this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
            });
        }
        return { features: features as never[], attribution: this.source.attribution };
    }
}

function cacheKey(layerId: string, bbox: BoundingBox): string {
    const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');
    return `layers/${layerId}/${box}.json`;
}
