/**
 * Keeps loaded values in memory for a while, for data that is soon outdated anyway. Concurrent callers share one load;
 * a failed load is not kept.
 */
export class ExpiringCache<T> {
    private readonly entries = new Map<string, { expiresAt: number; value: Promise<T> }>();

    constructor(
        private readonly lifetimeMs: number,
        private readonly now: () => number = Date.now
    ) {}

    get(key: string, load: () => Promise<T>): Promise<T> {
        const now = this.now();
        for (const [other, { expiresAt }] of this.entries) {
            if (expiresAt <= now) this.entries.delete(other);
        }
        const cached = this.entries.get(key);
        if (cached) return cached.value;
        const entry = { expiresAt: now + this.lifetimeMs, value: load() };
        this.entries.set(key, entry);
        entry.value.catch(() => {
            if (this.entries.get(key) === entry) this.entries.delete(key);
        });
        return entry.value;
    }
}
