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
        places: z.array(placeSchema).nullish(),
        sources: z.array(z.object({ type: z.string(), id: z.union([z.string(), z.number()]) })).nullish(),
        viewportHint: z
            .object({
                center: position,
                bearing: z.number().nullish(),
                rotatedWidthMeters: z.number().nullish(),
                rotatedHeightMeters: z.number().nullish(),
            })
            .nullish(),
    }),
    geometry: geometrySchema,
});

/** Lifts and runs. */
export const skiFeatureSchema = z.object({
    properties: z.object({
        status: z.string().nullish(),
        skiAreas: z.array(z.object({ properties: z.object({ id: z.string() }) })).nullish(),
    }),
    geometry: geometrySchema,
});

export type SkiAreaFeature = z.infer<typeof skiAreaFeatureSchema>;
export type SkiFeature = z.infer<typeof skiFeatureSchema>;
