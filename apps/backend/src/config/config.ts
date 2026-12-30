import { existsSync } from 'node:fs';
import { z } from 'zod';

/** `BaseMapDelivery` of the contracts, which the configuration may not import. */
const BASE_MAP_DELIVERIES = ['backend', 'direct'] as const;
const ELEVATION_SOURCE_IDS = ['mapterhorn', 'copernicus-glo30'] as const;

export const SNOW_DEPTH_SOURCE_IDS = [
    'slf',
    'meteoswiss',
    'geosphere',
    'avalanche-report',
    'meteotrentino',
    'dwd',
    'meteo-france',
    'snotel',
    'smhi',
    'chmi',
    'meteohub',
    'met-norway',
] as const;
export type SnowDepthSourceId = (typeof SNOW_DEPTH_SOURCE_IDS)[number];

/** The networks whose past winters can be imported, in the order of the import. Some have no current values, so they are no sources. */
export const SNOW_DEPTH_ARCHIVE_IDS = [
    'geosphere',
    'slf',
    'dwd',
    'meteo-france',
    'meteoswiss',
    'ehyd',
    'meteotrentino',
    'avalanche-report',
    'snotel',
    'ghcn-daily',
    'smhi',
    'chmi',
    'arpa-lombardia',
    'met-norway',
] as const satisfies readonly (SnowDepthSourceId | 'ehyd' | 'ghcn-daily' | 'arpa-lombardia')[];
export type SnowDepthArchiveId = (typeof SNOW_DEPTH_ARCHIVE_IDS)[number];

const configSchema = z.object({
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('127.0.0.1'),
    /** Key for the operator's endpoints (ADR-0058); without it they are switched off. Empty counts as missing. */
    ADMIN_API_KEY: z
        .string()
        .trim()
        .optional()
        .transform((key) => key || undefined),
    COPERNICUS_BASE_URL: z.url().default('https://copernicus-dem-30m.s3.amazonaws.com'),
    /** Elevation sources in priority order, finest first; GLO-30 last as the global fallback (ADR-0022). */
    ELEVATION_SOURCES: z
        .string()
        .default('mapterhorn,copernicus-glo30')
        .transform((s) => s.split(/[\s,]+/).filter(Boolean))
        .pipe(z.array(z.enum(ELEVATION_SOURCE_IDS)).min(1))
        .refine((ids) => ids.at(-1) === 'copernicus-glo30', 'must end with copernicus-glo30, the global fallback'),
    /** Tile server of the merged national elevation models (ADR-0046), or a copy hosted elsewhere. */
    MAPTERHORN_URL: z.url().default('https://tiles.mapterhorn.com'),
    MAX_REGION_AREA_KM2: z.coerce.number().positive().default(400),
    CACHE_DIR: z.string().min(1).default('.cache'),
    /** SQLite database of the measured snow depths (ADR-0055). Unlike the cache it cannot be loaded again. */
    DATABASE_FILE: z.string().min(1).default('.data/slopescape.db'),
    /** Downloaded OSM extracts and intermediate files of `npm run import:osm` (ADR-0020). */
    OSM_EXTRACT_DIR: z.string().min(1).default('.osm-extracts'),
    STATIC_DIR: z.string().min(1).optional(),
    /** Directory of the operator's `legal-notice.md` and `privacy.md` (ADR-0034); missing files are no pages. */
    LEGAL_DIR: z.string().min(1).default('.legal'),
    /** Legal notice and privacy policy hosted elsewhere; they take precedence over the files in `LEGAL_DIR`. */
    LEGAL_NOTICE_URL: z.url().optional(),
    PRIVACY_URL: z.url().optional(),
    MAX_GRID_SIZE: z.coerce.number().int().min(16).max(4096).default(1024),
    MAX_TEXTURE_SIZE: z.coerce.number().int().min(256).max(8192).default(8192),
    TILE_USER_AGENT: z.string().min(1).default('SlopeScape/0.1 (+https://github.com/malteroba/slopescape)'),
    OPENSKIDATA_BASE_URL: z.url().default('https://tiles.openskimap.org'),
    /** Overpass main instance first, then mirrors (NFR-RESIL-001). */
    OVERPASS_URLS: z
        .string()
        .default('https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter')
        .transform((s) => s.split(/[\s,]+/).filter(Boolean))
        .pipe(z.array(z.url()).min(1)),
    /** Weather forecasts (ADR-0043). */
    OPEN_METEO_URL: z.url().default('https://api.open-meteo.com'),
    /** Below the 10,000 of the free terms, which count all users of an IP address; each elevation is a call. */
    OPEN_METEO_MAX_CALLS_PER_DAY: z.coerce.number().int().positive().default(9_000),
    /** Networks measuring the snow depth, used together (ADR-0043); empty for none. */
    SNOW_DEPTH_SOURCES: z
        .string()
        .default(SNOW_DEPTH_SOURCE_IDS.join(','))
        .transform((s) => [...new Set(s.split(/[\s,]+/).filter(Boolean))])
        .pipe(z.array(z.enum(SNOW_DEPTH_SOURCE_IDS))),
    /** Client ID for the Frost API of MET Norway, free of charge; without it `met-norway` is left out. Empty counts as missing. */
    MET_NORWAY_CLIENT_ID: z
        .string()
        .trim()
        .optional()
        .transform((id) => id || undefined),
    /** Reads the stations around the ski areas regularly into the database, the only source of the snow depths shown (ADR-0055). */
    SNOW_DEPTH_COLLECTION_ENABLED: z.stringbool().default(true),
    /** Imports the past winters from the archives of the networks and keeps them up to date (ADR-0055). */
    SNOW_DEPTH_ARCHIVE_ENABLED: z.stringbool().default(true),
    /** The archives to import, of those that are sources too only with their network in `SNOW_DEPTH_SOURCES`; `all` for every one there is, empty for none. */
    SNOW_DEPTH_ARCHIVES: z
        .string()
        .default('all')
        .transform((s) => [...new Set(s.split(/[\s,]+/).filter(Boolean))])
        .pipe(z.array(z.enum(['all', ...SNOW_DEPTH_ARCHIVE_IDS])))
        .transform((ids): SnowDepthArchiveId[] => (ids.includes('all') ? [...SNOW_DEPTH_ARCHIVE_IDS] : ids.filter((id) => id !== 'all'))),
    /** ISO 3166-1 alpha-2 codes of the countries in the ski-area catalog; empty for all (FR-SEARCH-002). */
    SKI_CATALOG_COUNTRIES: z
        .string()
        .default('')
        .transform((s) =>
            s
                .split(/[\s,]+/)
                .filter(Boolean)
                .map((c) => c.toUpperCase())
        ),
    /** Leaves out neighbouring ski areas that are not connected and would be cut at the edge of the model (ADR-0035). */
    SKI_HIDE_CUT_NEIGHBOURS: z.stringbool().default(true),
    SKI_IMPORT_ENABLED: z.stringbool().default(true),
    SKI_IMPORT_INTERVAL_HOURS: z.coerce.number().positive().default(6),
    /** Cache lifetimes, checked on read, so changes apply to cached entries too (ADR-0018). */
    OSM_ELEMENTS_CACHE_DAYS: z.coerce.number().positive().default(365),
    MAP_LAYER_CACHE_DAYS: z.coerce.number().positive().default(14),
    TERRAIN_CACHE_DAYS: z.coerce.number().positive().default(30),
    TEXTURE_CACHE_DAYS: z.coerce.number().positive().default(30),
    MAP_TILE_CACHE_DAYS: z.coerce.number().positive().default(30),
    /** Files in the folders of these entries are deleted after this time, or after their lifetime if that is longer (ADR-0057). */
    CACHE_CLEANUP_DAYS: z.coerce.number().positive().default(90),
    /** Images of the map of ski areas: through this server, or `direct` from EOX to the browsers (ADR-0039). */
    BASE_MAP_DELIVERY: z.enum(BASE_MAP_DELIVERIES).default('backend'),
});

/** The names of all variables; `specs/10-configuration.md` lists them. */
export const CONFIG_VARIABLES: readonly string[] = Object.keys(configSchema.shape);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from the configuration in milliseconds. */
export const daysToMs = (days: number): number => days * DAY_MS;

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
    return configSchema.parse(env);
}

/**
 * Loads a local `.env` file (e.g. secrets like keyed Overpass URLs) into `process.env`, if it exists.
 * Variables already set in the environment take precedence.
 */
export function loadEnvFileIfExists(path: URL | string): boolean {
    if (!existsSync(path)) return false;
    process.loadEnvFile(path);
    return true;
}
