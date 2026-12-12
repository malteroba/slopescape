/** Runs at most `limit` tasks at the same time (tile servers ask for few parallel requests). */
export class ConcurrencyLimiter {
    private active = 0;
    private readonly queue: (() => void)[] = [];

    constructor(private readonly limit: number) {}

    /** Tasks waiting for a free slot. */
    get pending(): number {
        return this.queue.length;
    }

    async run<T>(task: () => Promise<T>): Promise<T> {
        if (this.active >= this.limit) {
            await new Promise<void>((resolve) => this.queue.push(resolve));
        }
        this.active++;
        try {
            return await task();
        } finally {
            this.active--;
            this.queue.shift()?.();
        }
    }
}
