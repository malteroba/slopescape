import type { Logger } from '@/application/ports/logger';
import type { FetchFn } from './retrying-fetch';

const SECRET_PARAMS = /^(key|api[-_]?key|token|access[-_]?token)$/i;
/** Path segments that look like API keys (e.g. `api.overpass.ch/v1/<API_KEY>/interpreter`). */
const SECRET_SEGMENT = /^(?=.*\d)(?=.*[a-z])[A-Za-z0-9_-]{20,}$/i;

/**
 * URL safe for logs: key-like path segments and secret query parameters are masked, long query
 * parameters (an Overpass query in `data`) are replaced by their length.
 */
export function redactUrl(url: string): string {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return url;
    }
    const path = parsed.pathname
        .split('/')
        .map((segment) => (SECRET_SEGMENT.test(segment) ? '***' : segment))
        .join('/');
    const params = [...parsed.searchParams].map(([name, value]) => {
        if (SECRET_PARAMS.test(name)) return `${name}=***`;
        return value.length > 100 ? `${name}=<${value.length} chars>` : `${name}=${value}`;
    });
    return `${parsed.origin}${path}${params.length > 0 ? `?${params.join('&')}` : ''}`;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Wraps `fetchFn` so every call to an external API is logged: `<source> GET <url> → <status> (<ms> ms)`
 * as info, error statuses and network errors as warnings.
 */
export function loggingFetch(fetchFn: FetchFn, log: Logger, source: string): FetchFn {
    return async (url, init) => {
        const method = init?.method ?? 'GET';
        const safeUrl = redactUrl(url);
        const startedAt = performance.now();
        const elapsedMs = (): number => Math.round(performance.now() - startedAt);
        try {
            const response = await fetchFn(url, init);
            const durationMs = elapsedMs();
            const fields = { source, method, url: safeUrl, status: response.status, durationMs };
            const message = `[${source}] ${method} ${safeUrl} → ${response.status} (${durationMs} ms)`;
            if (response.ok) log.info(message, fields);
            else log.warn(message, fields);
            return response;
        } catch (error) {
            const durationMs = elapsedMs();
            log.warn(`[${source}] ${method} ${safeUrl} failed after ${durationMs} ms: ${errorMessage(error)}`, {
                source,
                method,
                url: safeUrl,
                durationMs,
                error: errorMessage(error),
            });
            throw error;
        }
    };
}
