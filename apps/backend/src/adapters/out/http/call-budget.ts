export interface CallLimit {
    calls: number;
    perMs: number;
}

const MINUTE_MS = 60 * 1000;
const MAX_PAUSE_MS = 60 * MINUTE_MS;

/**
 * Keeps the calls to an API below the limits of its terms, whatever visitors or robots ask for (NFR-RESIL-002). Calls
 * beyond them fail at once instead of waiting: somebody is looking at the screen. Counted in memory, from zero after a
 * restart.
 */
export class CallBudget {
    private taken: { at: number; calls: number }[] = [];
    private pausedUntil = 0;
    private refusals = 0;

    constructor(
        private readonly source: string,
        private readonly limits: readonly CallLimit[],
        private readonly now: () => number = Date.now
    ) {}

    /** @throws Error if the calls would exceed a limit or the API has asked for a pause. */
    take(calls: number): void {
        const now = this.now();
        if (now < this.pausedUntil) {
            throw new Error(`${this.source} is not asked until ${new Date(this.pausedUntil).toISOString()} (it answered 429)`);
        }
        this.taken = this.taken.filter(({ at }) => this.limits.some(({ perMs }) => at > now - perMs));
        for (const limit of this.limits) {
            const used = this.taken.reduce((sum, entry) => (entry.at > now - limit.perMs ? sum + entry.calls : sum), 0);
            if (used + calls > limit.calls) {
                throw new Error(`${this.source} is not asked: ${limit.calls} calls in ${limit.perMs / MINUTE_MS} min are used up`);
            }
        }
        this.taken.push({ at: now, calls });
    }

    /** After HTTP 429: a minute without calls, twice as long after each further one in a row, at most an hour. */
    pause(retryAfterMs = 0): void {
        const pauseMs = Math.min(MAX_PAUSE_MS, MINUTE_MS * 2 ** this.refusals);
        this.refusals++;
        this.pausedUntil = this.now() + Math.max(pauseMs, retryAfterMs);
    }

    /** After an answer: the next pause is short again. */
    succeeded(): void {
        this.refusals = 0;
    }
}
