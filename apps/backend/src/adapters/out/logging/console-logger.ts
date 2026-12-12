import type { LogFields, Logger } from '@/application/ports/logger';

/** Plain-text log lines on the console; structured `fields` are not shown (ADR-0017). */
export class ConsoleLogger implements Logger {
    debug(message: string, _fields?: LogFields): void {
        console.debug(message);
    }

    info(message: string, _fields?: LogFields): void {
        console.info(message);
    }

    warn(message: string, _fields?: LogFields): void {
        console.warn(message);
    }

    error(message: string, _fields?: LogFields): void {
        console.error(message);
    }
}
