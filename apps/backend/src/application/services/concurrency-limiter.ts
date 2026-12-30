/** Runs at most `limit` tasks at the same time (tile servers ask for few parallel requests, large images need memory). */
export class ConcurrencyLimiter {
    private active = 0;
    private readonly queue: (() => void)[] = [];

    constructor(private readonly limit: number) {}

    /** Tasks waiting for a free slot. */
    get pending(): number {
        return this.queue.length;
    }

    async run<T>(task: () => Promise<T>): Promise<T> {
        const release = await this.acquire();
        try {
            return await task();
        } finally {
            release();
        }
    }

    /** Waits for a free slot and takes it, for work that is not a single call; to be released exactly once. */
    async acquire(): Promise<() => void> {
        if (this.active >= this.limit) {
            await new Promise<void>((resolve) => this.queue.push(resolve));
        }
        this.active++;
        return () => {
            this.active--;
            this.queue.shift()?.();
        };
    }
}
