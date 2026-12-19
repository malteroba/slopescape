import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, import.meta.dirname, '');
    return {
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
        build: {
            // three.js alone is ~500 kB minified; code splitting follows once there is more than one view.
            chunkSizeWarningLimit: 700,
        },
    };
});
