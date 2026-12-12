import type { FastifyBaseLogger } from 'fastify';
import type { LogFields, Logger } from '@/application/ports/logger';

type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

interface CompletedReply {
    statusCode: number;
    request: { method: string; url: string };
}

const isCompletedReply = (value: unknown): value is CompletedReply =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { statusCode?: unknown }).statusCode === 'number' &&
    typeof (value as { request?: { url?: unknown } }).request?.url === 'string';

const errorFields = (error: Error): LogFields => ({ name: error.name, message: error.message, stack: error.stack });

/**
 * Fastify's logger interface (pino style: `log.info(obj, msg)`) on top of the application `Logger`.
 * Fastify's "incoming request" entry is dropped; "request completed" becomes one entry per request.
 * Child bindings (the request id) become fields.
 */
export class FastifyLogger implements FastifyBaseLogger {
    level = 'info';

    constructor(
        private readonly log: Logger,
        private readonly bindings: LogFields = {}
    ) {}

    child(bindings: Record<string, unknown>): FastifyLogger {
        return new FastifyLogger(this.log, { ...this.bindings, ...bindings });
    }

    fatal = (objOrMsg: unknown, msg?: unknown): void => this.write('fatal', objOrMsg, msg);
    error = (objOrMsg: unknown, msg?: unknown): void => this.write('error', objOrMsg, msg);
    warn = (objOrMsg: unknown, msg?: unknown): void => this.write('warn', objOrMsg, msg);
    info = (objOrMsg: unknown, msg?: unknown): void => this.write('info', objOrMsg, msg);
    debug = (objOrMsg: unknown, msg?: unknown): void => this.write('debug', objOrMsg, msg);
    trace = (objOrMsg: unknown, msg?: unknown): void => this.write('trace', objOrMsg, msg);
    silent = (): void => undefined;

    private write(level: Level, objOrMsg: unknown, msg: unknown): void {
        if (msg === 'incoming request') return;
        const text = typeof msg === 'string' ? msg : undefined;
        const [message, fields] = this.entry(objOrMsg, text);
        const method = level === 'fatal' ? 'error' : level === 'trace' ? 'debug' : level;
        this.log[method](`[http] ${message}`, { ...this.bindings, ...fields });
    }

    private entry(objOrMsg: unknown, msg: string | undefined): [string, LogFields] {
        if (typeof objOrMsg === 'string') return [objOrMsg, {}];
        if (objOrMsg instanceof Error) return [msg ?? objOrMsg.message, { err: errorFields(objOrMsg) }];
        const { res, responseTime, err, ...details } = (objOrMsg ?? {}) as Record<string, unknown>;
        if (msg === 'request completed' && isCompletedReply(res)) {
            const durationMs = typeof responseTime === 'number' ? Math.round(responseTime) : undefined;
            const { method, url } = res.request;
            return [
                `${method} ${url} → ${res.statusCode} (${durationMs ?? '?'} ms)`,
                { method, url, statusCode: res.statusCode, durationMs },
            ];
        }
        return [msg ?? '', err instanceof Error ? { ...details, err: errorFields(err) } : details];
    }
}
