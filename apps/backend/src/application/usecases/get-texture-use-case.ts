import type { BlobCache } from '@/application/ports/blob-cache';
import type { ImageEncoder } from '@/application/ports/image-encoder';
import type { MapTileSource } from '@/application/ports/map-tile-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { TextureUnavailableError } from '@/domain/errors';
import type { RasterImage } from '@/domain/raster-image';
import type { RegionLimits } from '@/domain/region-limits';
import { type TextureSize, compositeOver, reprojectToBox, stitchTiles, textureSizeFor } from '@/domain/texture-rendering';
import { chooseZoom, mapTileKey, tileRangeCovering, tilesIn } from '@/domain/web-mercator';

/** Base sources in order of preference (first one covering the region wins) plus overlays drawn on top. */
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
        const candidates = composition.base.filter((source) => source.coverage.containsBox(bbox));

        for (const base of candidates) {
            const cached = await this.fromCache([base, ...composition.overlays], bbox, size);
            if (cached) {
                return cached;
            }
        }
        for (const base of candidates) {
            const rendered = await this.render(base, composition.overlays, bbox, size);
            if (rendered) {
                return rendered;
            }
        }
        throw new TextureUnavailableError(`No texture source covers the region for style "${style}".`);
    }

    private async render(
        base: MapTileSource,
        overlays: readonly MapTileSource[],
        bbox: BoundingBox,
        maxSize: number
    ): Promise<TextureResult | undefined> {
        const zoom = chooseZoom(bbox, maxSize, base.maxZoom);
        const size = textureSizeFor(bbox, zoom, maxSize);
        let image = await this.renderLayer(base, bbox, zoom, size, true);
        if (!image) {
            return undefined;
        }
        for (const overlay of overlays) {
            const overlayImage = await this.renderLayer(overlay, bbox, Math.min(zoom, overlay.maxZoom), size, false);
            if (overlayImage) {
                image = compositeOver(image, overlayImage);
            }
        }
        const sources = [base, ...overlays];
        const encoded = await this.encoder.encode(image);
        await this.cache.put(this.cacheKey(sources, bbox, maxSize), encoded);
        return this.result(encoded, sources);
    }

    /** Renders one source; with `complete`, a single tile without imagery makes the whole layer unusable. */
    private async renderLayer(
        source: MapTileSource,
        bbox: BoundingBox,
        zoom: number,
        size: TextureSize,
        complete: boolean
    ): Promise<RasterImage | undefined> {
        const range = tileRangeCovering(bbox, zoom);
        const tiles = new Map<string, RasterImage>();
        let missing = false;
        await Promise.all(
            tilesIn(range).map(async (tile) => {
                const image = await source.readTile(tile);
                if (image) {
                    tiles.set(mapTileKey(tile), image);
                } else {
                    missing = true;
                }
            })
        );
        if (complete && missing) {
            return undefined;
        }
        return reprojectToBox(stitchTiles(range, tiles), range, bbox, size);
    }

    private async fromCache(sources: readonly MapTileSource[], bbox: BoundingBox, maxSize: number): Promise<TextureResult | undefined> {
        const blob = await this.cache.get(this.cacheKey(sources, bbox, maxSize), {
            maxAgeMs: this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
        });
        return blob && this.result(new Uint8Array(await blob.arrayBuffer()), sources);
    }

    private result(image: Uint8Array, sources: readonly MapTileSource[]): TextureResult {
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
