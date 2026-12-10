import path from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
    viteConfig({ mode: 'test', command: 'serve' }),
    defineConfig({
        resolve: {
            alias: {
                '~': path.resolve(import.meta.dirname, 'test'),
            },
        },
        test: {
            name: 'frontend',
            root: import.meta.dirname,
            environment: 'node',
            include: ['test/**/*.test.ts'],
        },
    })
);
