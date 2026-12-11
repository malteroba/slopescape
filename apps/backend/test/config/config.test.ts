import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, loadEnvFileIfExists } from '@/config/config';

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
