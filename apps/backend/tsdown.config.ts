import { defineConfig } from 'tsdown';

export default defineConfig({
    entry: ['src/main.ts'],
    platform: 'node',
    format: 'esm',
    target: 'node24',
    deps: { alwaysBundle: ['@slopescape/contracts'] },
});
