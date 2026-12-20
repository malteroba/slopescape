import { z } from 'zod';

const position = z.array(z.number()).min(2);

/** Any GeoJSON geometry; coordinates are flattened, so the nesting depth is not checked. */
export const geometrySchema = z
    .object({ type: z.string(), coordinates: z.array(z.unknown()) })
    .nullable()
    .optional();

export const metadataSchema = z.object({
    formatVersion: z.string(),
    run: z.object({ finishedAt: z.string().min(1) }),
});

const placeSchema = z.object({
    iso3166_1Alpha2: z.string().nullish(),
    localized: z.object({
        en: z.object({ country: z.string().nullish(), region: z.string().nullish(), locality: z.string().nullish() }),
    }),
});

export const skiAreaFeatureSchema = z.object({
    properties: z.object({
        id: z.string(),
        name: z.string().nullish(),
        status: z.string().nullish(),
        activities: z.array(z.string()).nullish(),
        runConvention: z.string().nullish(),
        places: z.array(placeSchema).nullish(),
        sources: z.array(z.object({ type: z.string(), id: z.union([z.string(), z.number()]) })).nullish(),
        websites: z.array(z.string()).nullish(),
        viewportHint: z
            .object({
                center: position,
                bearing: z.number().nullish(),
                rotatedWidthMeters: z.number().nullish(),
                rotatedHeightMeters: z.number().nullish(),
            })
            .nullish(),
        // only what the catalog keeps (FR-SEARCH-013); unknown keys are dropped
        statistics: z
            .object({
                minElevation: z.number().nullish(),
                maxElevation: z.number().nullish(),
                runs: z
                    .object({
                        byActivity: z
                            .record(
                                z.string(),
                                z.object({
                                    byDifficulty: z.record(z.string(), z.object({ lengthInKm: z.number().nullish() })).nullish(),
                                })
                            )
                            .nullish(),
                    })
                    .nullish(),
            })
            .nullish(),
    }),
    geometry: geometrySchema,
});

const skiFeatureProperties = {
    status: z.string().nullish(),
    name: z.string().nullish(),
    ref: z.string().nullish(),
    skiAreas: z.array(z.object({ properties: z.object({ id: z.string() }) })).nullish(),
};

export const liftFeatureSchema = z.object({
    properties: z.object({
        ...skiFeatureProperties,
        liftType: z.string().nullish(),
        tunnel: z.boolean().nullish(),
        capacity: z.number().nullish(),
        occupancy: z.number().nullish(),
        duration: z.number().nullish(),
        heating: z.boolean().nullish(),
        bubble: z.boolean().nullish(),
        detachable: z.boolean().nullish(),
    }),
    geometry: geometrySchema,
});

export const runFeatureSchema = z.object({
    properties: z.object({
        ...skiFeatureProperties,
        uses: z.array(z.string()).nullish(),
        difficulty: z.string().nullish(),
        tunnel: z.boolean().nullish(),
        grooming: z.string().nullish(),
        lit: z.boolean().nullish(),
    }),
    geometry: geometrySchema,
});

export type SkiAreaFeature = z.infer<typeof skiAreaFeatureSchema>;
export type LiftFeature = z.infer<typeof liftFeatureSchema>;
export type RunFeature = z.infer<typeof runFeatureSchema>;
