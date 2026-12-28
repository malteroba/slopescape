import { z } from 'zod';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { SkiAreaCatalog, SkiAreaCatalogSnapshot } from '@/application/ports/ski-area-catalog';
import { BoundingBox } from '@/domain/bounding-box';
import { RUN_CONVENTIONS, SKI_AREA_ACTIVITIES, type SkiArea } from '@/domain/ski-area';

const FORMAT_VERSION = 1;
const KEY = 'skidata/catalog.json';

const storedAreaSchema = z.object({
    id: z.string(),
    name: z.string(),
    countryCode: z.string(),
    countryName: z.string(),
    regionName: z.string().optional(),
    locality: z.string().optional(),
    otherPlaces: z.array(z.object({ countryCode: z.string(), countryName: z.string(), regionName: z.string().optional() })).optional(),
    activities: z.array(z.enum(SKI_AREA_ACTIVITIES)),
    runConvention: z.enum(RUN_CONVENTIONS).optional(),
    /** `[minLon, minLat, maxLon, maxLat]` */
    region: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    isExcerpt: z.boolean(),
    /** `[lon, lat]` */
    anchor: z.tuple([z.number(), z.number()]),
    liftCount: z.number().int().nonnegative(),
    statistics: z
        .object({
            runLengthKm: z.record(z.string(), z.number()),
            minElevationM: z.number().optional(),
            maxElevationM: z.number().optional(),
        })
        .optional(),
    runElevationM: z.number().optional(),
    website: z.string().optional(),
});

const storedCatalogSchema = z.object({
    formatVersion: z.literal(FORMAT_VERSION),
    version: z.string(),
    importedAt: z.iso.datetime(),
    areas: z.array(storedAreaSchema),
});

type StoredArea = z.infer<typeof storedAreaSchema>;

/** Stores the derived ski-area catalog as one JSON file in the `BlobCache` (written atomically). */
export class BlobCacheSkiAreaCatalog implements SkiAreaCatalog {
    constructor(private readonly cache: BlobCache) {}

    async load(): Promise<SkiAreaCatalogSnapshot | undefined> {
        const blob = await this.cache.get(KEY);
        if (!blob) return undefined;
        // An unreadable or outdated catalog counts as missing; the next import replaces it.
        const stored = storedCatalogSchema.safeParse(parseJson(await blob.text())).data;
        if (!stored) return undefined;
        return { version: stored.version, importedAt: new Date(stored.importedAt), areas: stored.areas.map(fromStored) };
    }

    async save(snapshot: SkiAreaCatalogSnapshot): Promise<void> {
        const stored: z.infer<typeof storedCatalogSchema> = {
            formatVersion: FORMAT_VERSION,
            version: snapshot.version,
            importedAt: snapshot.importedAt.toISOString(),
            areas: snapshot.areas.map(toStored),
        };
        await this.cache.put(KEY, new TextEncoder().encode(JSON.stringify(stored)));
    }
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

function toStored(area: SkiArea): StoredArea {
    const { region, anchor, otherPlaces, ...rest } = area;
    return {
        ...rest,
        ...(otherPlaces && { otherPlaces: [...otherPlaces] }),
        activities: [...rest.activities],
        region: [region.minLon, region.minLat, region.maxLon, region.maxLat],
        anchor: [anchor.lon, anchor.lat],
    };
}

function fromStored({ region, anchor, ...rest }: StoredArea): SkiArea {
    return { ...rest, region: BoundingBox.create(...region), anchor: { lon: anchor[0], lat: anchor[1] } };
}
