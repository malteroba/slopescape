import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONFIG_VARIABLES, SNOW_DEPTH_ARCHIVE_IDS, SNOW_DEPTH_SOURCE_IDS, loadConfig, loadEnvFileIfExists } from '@/config/config';

const KEYS = ['SLOPESCAPE_TEST_FROM_FILE', 'SLOPESCAPE_TEST_FROM_ENV'];

describe('loadConfig', () => {
    it('defaults OVERPASS_URLS to overpass-api.de first', () => {
        expect(loadConfig({}).OVERPASS_URLS[0]).toBe('https://overpass-api.de/api/interpreter');
    });

    it('splits an overridden OVERPASS_URLS list', () => {
        const config = loadConfig({
            OVERPASS_URLS: 'https://api.overpass.ch/v1/KEY/interpreter, https://overpass-api.de/api/interpreter',
        });
        expect(config.OVERPASS_URLS).toEqual(['https://api.overpass.ch/v1/KEY/interpreter', 'https://overpass-api.de/api/interpreter']);
    });
});

describe('ski catalog countries (FR-SEARCH-002)', () => {
    it('are not limited by default', () => {
        expect(loadConfig({}).SKI_CATALOG_COUNTRIES).toEqual([]);
    });

    it('can be limited to a list', () => {
        expect(loadConfig({ SKI_CATALOG_COUNTRIES: 'at, CH de' }).SKI_CATALOG_COUNTRIES).toEqual(['AT', 'CH', 'DE']);
    });
});

describe('cut neighbouring ski areas (ADR-0035)', () => {
    it('are hidden by default and can be shown', () => {
        expect(loadConfig({}).SKI_HIDE_CUT_NEIGHBOURS).toBe(true);
        expect(loadConfig({ SKI_HIDE_CUT_NEIGHBOURS: 'false' }).SKI_HIDE_CUT_NEIGHBOURS).toBe(false);
    });
});

describe('legal pages (ADR-0034)', () => {
    it('defaults to the files in .legal without URLs', () => {
        const config = loadConfig({});
        expect(config.LEGAL_DIR).toBe('.legal');
        expect(config.LEGAL_NOTICE_URL).toBeUndefined();
        expect(config.PRIVACY_URL).toBeUndefined();
    });

    it('accepts URLs of pages hosted elsewhere and rejects other values', () => {
        const config = loadConfig({ LEGAL_NOTICE_URL: 'https://example.org/impressum', PRIVACY_URL: 'https://example.org/datenschutz' });
        expect(config.LEGAL_NOTICE_URL).toBe('https://example.org/impressum');
        expect(config.PRIVACY_URL).toBe('https://example.org/datenschutz');
        expect(() => loadConfig({ PRIVACY_URL: 'datenschutz' })).toThrow();
    });
});

describe('snow depth sources (ADR-0043)', () => {
    it('are all networks by default and can be limited or switched off', () => {
        expect(loadConfig({}).SNOW_DEPTH_SOURCES).toEqual([...SNOW_DEPTH_SOURCE_IDS]);
        expect(loadConfig({ SNOW_DEPTH_SOURCES: 'slf, snotel' }).SNOW_DEPTH_SOURCES).toEqual(['slf', 'snotel']);
        expect(loadConfig({ SNOW_DEPTH_SOURCES: '' }).SNOW_DEPTH_SOURCES).toEqual([]);
        expect(() => loadConfig({ SNOW_DEPTH_SOURCES: 'unknown' })).toThrow();
    });
});

describe('snow depth archives (ADR-0055)', () => {
    it('are all archives by default and can be switched one by one', () => {
        expect(loadConfig({}).SNOW_DEPTH_ARCHIVES).toEqual([...SNOW_DEPTH_ARCHIVE_IDS]);
        expect(loadConfig({ SNOW_DEPTH_ARCHIVES: 'all' }).SNOW_DEPTH_ARCHIVES).toEqual([...SNOW_DEPTH_ARCHIVE_IDS]);
        expect(loadConfig({ SNOW_DEPTH_ARCHIVES: 'slf,all' }).SNOW_DEPTH_ARCHIVES).toEqual([...SNOW_DEPTH_ARCHIVE_IDS]);
        expect(loadConfig({ SNOW_DEPTH_ARCHIVES: 'slf, dwd' }).SNOW_DEPTH_ARCHIVES).toEqual(['slf', 'dwd']);
        expect(loadConfig({ SNOW_DEPTH_ARCHIVES: '' }).SNOW_DEPTH_ARCHIVES).toEqual([]);
    });

    it('include eHYD and GHCN-Daily, which have no current values', () => {
        expect(loadConfig({ SNOW_DEPTH_ARCHIVES: 'ehyd,ghcn-daily' }).SNOW_DEPTH_ARCHIVES).toEqual(['ehyd', 'ghcn-daily']);
        expect(() => loadConfig({ SNOW_DEPTH_SOURCES: 'ehyd' })).toThrow();
        expect(() => loadConfig({ SNOW_DEPTH_SOURCES: 'ghcn-daily' })).toThrow();
    });

    it('take an empty client ID of MET Norway as missing', () => {
        expect(loadConfig({ MET_NORWAY_CLIENT_ID: ' ' }).MET_NORWAY_CLIENT_ID).toBeUndefined();
        expect(loadConfig({ MET_NORWAY_CLIENT_ID: 'id' }).MET_NORWAY_CLIENT_ID).toBe('id');
    });

    it('reject unknown networks', () => {
        expect(() => loadConfig({ SNOW_DEPTH_ARCHIVES: 'unknown' })).toThrow();
    });
});

describe('elevation sources (FR-TERRAIN-009)', () => {
    it('default to Mapterhorn first and GLO-30 as the fallback', () => {
        expect(loadConfig({})).toMatchObject({
            ELEVATION_SOURCES: ['mapterhorn', 'copernicus-glo30'],
            MAPTERHORN_URL: 'https://tiles.mapterhorn.com',
        });
    });

    it('accept GLO-30 alone', () => {
        expect(loadConfig({ ELEVATION_SOURCES: 'copernicus-glo30' }).ELEVATION_SOURCES).toEqual(['copernicus-glo30']);
    });

    it.each(['mapterhorn', 'copernicus-glo30,mapterhorn', 'bev-als-dtm,copernicus-glo30', 'srtm,copernicus-glo30'])(
        'reject %s',
        (value) => {
            expect(() => loadConfig({ ELEVATION_SOURCES: value })).toThrow();
        }
    );
});

describe('cache lifetimes', () => {
    it('default to 365 days for OSM elements, 14 for layers and 30 for textures and tiles', () => {
        expect(loadConfig({})).toMatchObject({
            OSM_ELEMENTS_CACHE_DAYS: 365,
            MAP_LAYER_CACHE_DAYS: 14,
            TEXTURE_CACHE_DAYS: 30,
            MAP_TILE_CACHE_DAYS: 30,
            BASE_MAP_DELIVERY: 'backend',
        });
    });

    it('accepts fractional days and rejects non-positive values', () => {
        expect(loadConfig({ MAP_LAYER_CACHE_DAYS: '0.5' }).MAP_LAYER_CACHE_DAYS).toBe(0.5);
        expect(() => loadConfig({ OSM_ELEMENTS_CACHE_DAYS: '0' })).toThrow();
    });
});

describe('loadEnvFileIfExists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'slopescape-env-'));

    afterEach(() => {
        for (const key of KEYS) delete process.env[key];
    });

    it('returns false when the file is missing', () => {
        expect(loadEnvFileIfExists(join(dir, 'missing.env'))).toBe(false);
    });

    it('loads variables but keeps values already set in the environment', () => {
        const file = join(dir, '.env');
        writeFileSync(file, 'SLOPESCAPE_TEST_FROM_FILE=file\nSLOPESCAPE_TEST_FROM_ENV=file\n');
        process.env.SLOPESCAPE_TEST_FROM_ENV = 'env';

        expect(loadEnvFileIfExists(file)).toBe(true);
        expect(process.env.SLOPESCAPE_TEST_FROM_FILE).toBe('file');
        expect(process.env.SLOPESCAPE_TEST_FROM_ENV).toBe('env');

        rmSync(dir, { recursive: true, force: true });
    });
});

describe('specs/10-configuration.md', () => {
    const spec = readFileSync(new URL('../../../../specs/10-configuration.md', import.meta.url), 'utf8');
    const backend = spec.slice(spec.indexOf('## Backend'), spec.indexOf('## Docker image'));
    const documented = new Map([...backend.matchAll(/^\| `([A-Z\d_]+)` \| (.*?) \|/gm)].map(([, name, value]) => [name!, value!]));

    it('lists every variable of the backend', () => {
        expect([...documented.keys()].toSorted()).toEqual([...CONFIG_VARIABLES].toSorted());
    });

    it('names the defaults', () => {
        const defaults = new Map(Object.entries(loadConfig({})).map(([name, value]) => [name, String(value)]));
        for (const [name, value] of documented) {
            const text = value.startsWith('–') ? '' : value.replaceAll(/`|<br>/g, '');
            // the configuration holds the archives that `all` stands for
            const expected = text === 'all' ? SNOW_DEPTH_ARCHIVE_IDS.join(',') : text;
            expect(expected, name).toBe(defaults.get(name) ?? '');
        }
    });
});

describe('ADMIN_API_KEY (ADR-0058)', () => {
    it('is missing by default and when empty', () => {
        expect(loadConfig({}).ADMIN_API_KEY).toBeUndefined();
        expect(loadConfig({ ADMIN_API_KEY: ' ' }).ADMIN_API_KEY).toBeUndefined();
        expect(loadConfig({ ADMIN_API_KEY: 'key' }).ADMIN_API_KEY).toBe('key');
    });
});
