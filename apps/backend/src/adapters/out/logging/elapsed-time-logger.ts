import type { LogFields, Logger } from '@/application/ports/logger';

/** Prefixes every message with the time since the logger was created, e.g. `[12:05]`, for long batch runs. */
export class ElapsedTimeLogger implements Logger {
    private readonly startedAt: number;

    constructor(
        private readonly inner: Logger,
        private readonly now: () => number = Date.now
    ) {
        this.startedAt = now();
    }

    debug(message: string, fields?: LogFields): void {
        this.inner.debug(this.prefixed(message), fields);
    }

    info(message: string, fields?: LogFields): void {
        this.inner.info(this.prefixed(message), fields);
    }

    warn(message: string, fields?: LogFields): void {
        this.inner.warn(this.prefixed(message), fields);
    }

    error(message: string, fields?: LogFields): void {
        this.inner.error(this.prefixed(message), fields);
    }

    private prefixed(message: string): string {
        const seconds = Math.floor((this.now() - this.startedAt) / 1000);
        const minutes = Math.floor(seconds / 60);
        return `[${minutes}:${String(seconds % 60).padStart(2, '0')}] ${message}`;
    }
}
