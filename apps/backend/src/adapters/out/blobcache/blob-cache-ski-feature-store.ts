import { z } from 'zod';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { SkiFeatureStore } from '@/application/ports/ski-feature-store';
import type { Polyline, SkiAreaFeatures, SkiLift, SkiRun } from '@/domain/ski-feature';

const FORMAT_VERSION = 1;

/** Flat `[lon0, lat0, lon1, lat1, …]` in micro-degrees. */
const storedLineSchema = z.array(z.number().int());
const neighbourSchema = z.enum(['shown', 'cut']).optional();

const storedFeaturesSchema = z.object({
    formatVersion: z.literal(FORMAT_VERSION),
    lifts: z.array(
        z.object({
            name: z.string().optional(),
            ref: z.string().optional(),
            liftType: z.string().optional(),
            tunnel: z.literal(true).optional(),
            details: z
                .object({
                    capacity: z.number().optional(),
                    occupancy: z.number().optional(),
                    durationS: z.number().optional(),
                    heating: z.boolean().optional(),
                    bubble: z.boolean().optional(),
                    detachable: z.boolean().optional(),
                })
                .optional(),
            neighbour: neighbourSchema,
            lines: z.array(storedLineSchema),
        })
    ),
    runs: z.array(
        z.object({
            name: z.string().optional(),
            ref: z.string().optional(),
            uses: z.array(z.string()),
            difficulty: z.string().optional(),
            tunnel: z.literal(true).optional(),
            details: z.object({ grooming: z.string().optional(), lit: z.boolean().optional() }).optional(),
            neighbour: neighbourSchema,
            isArea: z.boolean(),
            lines: z.array(storedLineSchema),
        })
    ),
});

type StoredFeatures = z.infer<typeof storedFeaturesSchema>;

const key = (skiAreaId: string): string => `skidata/features/${skiAreaId}.json`;

/** One JSON file per ski area in the `BlobCache` (ADR-0008); overwritten by every import. */
export class BlobCacheSkiFeatureStore implements SkiFeatureStore {
    constructor(private readonly cache: BlobCache) {}

    async save(skiAreaId: string, features: SkiAreaFeatures): Promise<void> {
        const stored: StoredFeatures = {
            formatVersion: FORMAT_VERSION,
            lifts: features.lifts.map((lift) => ({ ...lift, lines: lift.lines.map(toStoredLine) })),
            runs: features.runs.map((run) => ({ ...run, uses: [...run.uses], lines: run.lines.map(toStoredLine) })),
        };
        await this.cache.put(key(skiAreaId), new TextEncoder().encode(JSON.stringify(stored)));
    }

    async load(skiAreaId: string): Promise<SkiAreaFeatures | undefined> {
        const blob = await this.cache.get(key(skiAreaId));
        if (!blob) return undefined;
        // An unreadable or outdated file counts as missing; the next import replaces it.
        const stored = storedFeaturesSchema.safeParse(parseJson(await blob.text())).data;
        if (!stored) return undefined;
        return {
            lifts: stored.lifts.map((lift): SkiLift => ({ ...lift, lines: lift.lines.map(fromStoredLine) })),
            runs: stored.runs.map((run): SkiRun => ({ ...run, lines: run.lines.map(fromStoredLine) })),
        };
    }
}

const toStoredLine = (line: Polyline): number[] => Array.from(line);
const fromStoredLine = (line: number[]): Polyline => Int32Array.from(line);

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}
