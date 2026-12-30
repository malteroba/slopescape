/** Runs `load` once per key while it is pending; concurrent callers get the same promise. */
export function shared<T>(inFlight: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
    let pending = inFlight.get(key);
    if (!pending) {
        pending = load().finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
    }
    return pending;
}
