import type { LogFields, Logger } from '@/application/ports/logger';

type Level = 'debug' | 'info' | 'warn' | 'error';

/** Collects log entries instead of printing them. */
export class FakeLogger implements Logger {
    readonly entries: { level: Level; message: string; fields?: LogFields }[] = [];

    debug(message: string, fields?: LogFields): void {
        this.entries.push({ level: 'debug', message, fields });
    }

    info(message: string, fields?: LogFields): void {
        this.entries.push({ level: 'info', message, fields });
    }

    warn(message: string, fields?: LogFields): void {
        this.entries.push({ level: 'warn', message, fields });
    }

    error(message: string, fields?: LogFields): void {
        this.entries.push({ level: 'error', message, fields });
    }

    messages(level?: Level): string[] {
        return this.entries.filter((entry) => level === undefined || entry.level === level).map((entry) => entry.message);
    }
}
