import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** Vite puts content-hashed files into `assets/`; they never change under the same name. */
const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

/**
 * Serves the built frontend from `root` under `/` (single-image deployment). `index.html` and other
 * unhashed files are revalidated on every request, so a new deployment takes effect immediately.
 */
export async function registerStaticFiles(app: FastifyInstance, root: string): Promise<void> {
    await app.register(fastifyStatic, {
        root,
        cacheControl: false,
        setHeaders: (reply, filePath) => {
            reply.header('cache-control', /[\\/]assets[\\/]/.test(filePath) ? IMMUTABLE : REVALIDATE);
        },
    });
}
