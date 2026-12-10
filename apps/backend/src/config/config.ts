import { z } from 'zod';

const configSchema = z.object({
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('127.0.0.1'),
    COPERNICUS_BASE_URL: z.url().default('https://copernicus-dem-30m.s3.amazonaws.com'),
    MAX_REGION_AREA_KM2: z.coerce.number().positive().default(400),
    CACHE_DIR: z.string().min(1).default('.cache'),
    MAX_GRID_SIZE: z.coerce.number().int().min(16).max(4096).default(1024),
    MAX_TEXTURE_SIZE: z.coerce.number().int().min(256).max(8192).default(4096),
    TILE_USER_AGENT: z.string().min(1).default('SkiMap/0.1 (self-hosted 3D ski area viewer)'),
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
    return configSchema.parse(env);
}
