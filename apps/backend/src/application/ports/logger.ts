/** Additional structured data of a log entry. */
export type LogFields = Readonly<Record<string, unknown>>;

/**
 * Application log (ADR-0017). The message is a complete, human-readable sentence; `fields` carry
 * structured details that only structured (JSON) output shows.
 */
export interface Logger {
    debug(message: string, fields?: LogFields): void;
    info(message: string, fields?: LogFields): void;
    warn(message: string, fields?: LogFields): void;
    error(message: string, fields?: LogFields): void;
}
