import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        projects: [
            'packages/*/vitest.config.ts',
            'apps/*/vitest.config.ts',
            { test: { name: 'architecture', include: ['test/**/*.test.ts'] } },
        ],
        coverage: {
            provider: 'v8',
            include: ['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts'],
        },
    },
});
