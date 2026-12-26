import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { type Plugin, defineConfig, loadEnv } from 'vite';

/**
 * `public/rendering-style.json` is both served as a file and bundled as the default style. Vite warns about imports
 * from `public/`, so the import gets a module ID of its own.
 */
function shippedRenderingStyle(): Plugin {
    const file = path.resolve(import.meta.dirname, 'public/rendering-style.json');
    const moduleId = '\0shipped-rendering-style.json';
    return {
        name: 'shipped-rendering-style',
        enforce: 'pre',
        resolveId: (source, importer) => (importer && path.resolve(path.dirname(importer), source) === file ? moduleId : undefined),
        async load(id) {
            if (id !== moduleId) return undefined;
            this.addWatchFile(file);
            return readFile(file, 'utf8');
        },
    };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, import.meta.dirname, '');
    return {
        plugins: [shippedRenderingStyle()],
        resolve: {
            alias: {
                '@': path.resolve(import.meta.dirname, 'src'),
            },
        },
        server: {
            allowedHosts: true, // ok for local development
            host: true,
            port: Number(env.FRONTEND_PORT ?? 5173),
            proxy: {
                '/api/': {
                    target: env.API_PROXY_TARGET ?? 'http://localhost:3000',
                    changeOrigin: true,
                },
                // the operator's legal pages, rendered by the backend (ADR-0034)
                '/legal/': {
                    target: env.API_PROXY_TARGET ?? 'http://localhost:3000',
                    changeOrigin: true,
                },
            },
        },
        css: {
            // for the named window sizes of `src/styles/media.css`
            transformer: 'lightningcss',
            lightningcss: { drafts: { customMedia: true } },
        },
        build: {
            // three.js alone is ~500 kB minified; it comes with the scene renderer in a chunk of its own (NFR-PERF-007)
            chunkSizeWarningLimit: 700,
        },
    };
});
