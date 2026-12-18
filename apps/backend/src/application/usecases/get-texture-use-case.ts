import type { BlobCache } from '@/application/ports/blob-cache';
import type { ImageEncoder } from '@/application/ports/image-encoder';
import type { MapTileSource } from '@/application/ports/map-tile-source';
import { BoundingBox } from '@/domain/bounding-box';
import { TextureUnavailableError } from '@/domain/errors';
import type { RasterImage } from '@/domain/raster-image';
import type { RegionLimits } from '@/domain/region-limits';
import {
    type TextureSize,
    compositeOver,
    isOpaque,
    isOpaqueWithin,
    reprojectToBox,
    stitchTiles,
    textureSizeFor,
} from '@/domain/texture-rendering';
import { TILE_SIZE, chooseZoom, mapTileKey, tileBounds, tileRangeCovering, tilesIn } from '@/domain/web-mercator';

/**
 * Base sources in order of preference plus overlays drawn on top. Every pixel comes from the first base source with
 * imagery there, so a region on a border combines national orthophotos (and a global fallback for the rest).
 */
export interface TextureComposition {
    base: readonly MapTileSource[];
    overlays: readonly MapTileSource[];
}

export interface TextureResult {
    image: Uint8Array;
    contentType: string;
    sources: string[];
    attributions: string[];
}

export interface GetTextureOptions {
    maxTextureSize: number;
    /** Lifetime of rendered textures in the cache (tiles are cached by the sources themselves). */
    cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class GetTextureUseCase {
    constructor(
        private readonly compositions: Readonly<Record<string, TextureComposition>>,
        private readonly encoder: ImageEncoder,
        private readonly cache: BlobCache,
        private readonly limits: RegionLimits,
        private readonly options: GetTextureOptions
    ) {}

    async execute(bbox: BoundingBox, style: string, maxSize = this.options.maxTextureSize): Promise<TextureResult> {
        this.limits.assertWithinLimits(bbox);
        const composition = this.compositions[style];
        if (!composition) {
            throw new TextureUnavailableError(`Unknown texture style "${style}".`);
        }
        const size = Math.min(maxSize, this.options.maxTextureSize);
        const bases = composition.base.filter((source) => source.coverage.intersects(bbox));
        const key = this.cacheKey([...bases, ...composition.overlays], bbox, size);
        const rendered = (await this.fromCache(key)) ?? (await this.render(bases, composition.overlays, bbox, size, key));
        if (!rendered) {
            throw new TextureUnavailableError(`No texture source covers the region for style "${style}".`);
        }
        return rendered;
    }

    private async render(
        bases: readonly MapTileSource[],
        overlays: readonly MapTileSource[],
        bbox: BoundingBox,
        maxSize: number,
        key: string
    ): Promise<TextureResult | undefined> {
        if (bases.length === 0) {
            return undefined;
        }
        const zoom = chooseZoom(bbox, maxSize, Math.max(...bases.map((source) => source.maxZoom)));
        const size = textureSizeFor(bbox, zoom, maxSize);
        let image: RasterImage | undefined;
        const used: MapTileSource[] = [];
        // each further source only fills the pixels the preferred ones left transparent
        for (const base of bases) {
            const layer = await this.renderLayer(base, bbox, Math.min(zoom, base.maxZoom), size, image);
            if (layer) {
                image = image ? compositeOver(layer, image) : layer;
                used.push(base);
            }
            if (image && isOpaque(image)) {
                break;
            }
        }
        if (!image) {
            return undefined;
        }
        for (const overlay of overlays) {
            const overlayImage = await this.renderLayer(overlay, bbox, Math.min(zoom, overlay.maxZoom), size);
            if (overlayImage) {
                image = compositeOver(image, overlayImage);
            }
        }
        const sources = [...used, ...overlays].map((s) => ({ sourceId: s.sourceId, attribution: s.attribution }));
        const encoded = await this.encoder.encode(image);
        await this.cache.put(key, encoded);
        await this.cache.put(`${key}.json`, new TextEncoder().encode(JSON.stringify(sources)));
        return this.result(encoded, sources);
    }

    /**
     * Renders the tiles of one source that lie in its coverage and, with `below`, that cover pixels still transparent
     * there; `undefined` if the source delivered no tile.
     */
    private async renderLayer(
        source: MapTileSource,
        bbox: BoundingBox,
        zoom: number,
        size: TextureSize,
        below?: RasterImage
    ): Promise<RasterImage | undefined> {
        const range = tileRangeCovering(bbox, zoom);
        const tiles = new Map<string, RasterImage>();
        const wanted = tilesIn(range).filter((tile) => {
            const bounds = tileBounds(tile);
            // one tile pixel more on each side: bilinear sampling of the pixels to fill reaches that far
            const margin = { lon: bounds.widthDeg / TILE_SIZE, lat: bounds.heightDeg / TILE_SIZE };
            const reach = BoundingBox.create(
                Math.max(-180, bounds.minLon - margin.lon),
                bounds.minLat - margin.lat,
                Math.min(180, bounds.maxLon + margin.lon),
                bounds.maxLat + margin.lat
            );
            return source.coverage.intersects(bounds) && !(below && isOpaqueWithin(below, bbox, reach));
        });
        await Promise.all(
            wanted.map(async (tile) => {
                const image = await source.readTile(tile);
                if (image) {
                    tiles.set(mapTileKey(tile), image);
                }
            })
        );
        return tiles.size === 0 ? undefined : reprojectToBox(stitchTiles(range, tiles), range, bbox, size);
    }

    private async fromCache(key: string): Promise<TextureResult | undefined> {
        const options = { maxAgeMs: this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS };
        const [blob, meta] = await Promise.all([this.cache.get(key, options), this.cache.get(`${key}.json`, options)]);
        if (!blob || !meta) {
            return undefined;
        }
        const sources = JSON.parse(await meta.text()) as CachedSource[];
        return this.result(new Uint8Array(await blob.arrayBuffer()), sources);
    }

    private result(image: Uint8Array, sources: readonly CachedSource[]): TextureResult {
        return {
            image,
            contentType: this.encoder.contentType,
            sources: sources.map((s) => s.sourceId),
            attributions: [...new Set(sources.map((s) => s.attribution))],
        };
    }

    private cacheKey(sources: readonly MapTileSource[], bbox: BoundingBox, maxSize: number): string {
        const box = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].map((v) => v.toFixed(6)).join('_');
        return `textures/${sources.map((s) => s.sourceId).join('__')}/${box}_${maxSize}.${this.encoder.fileExtension}`;
    }
}

/** Source of a cached texture, stored next to it. */
interface CachedSource {
    sourceId: string;
    attribution: string;
}
