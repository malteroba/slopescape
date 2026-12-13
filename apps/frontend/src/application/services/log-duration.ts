/**
 * Runs `job` and logs how long it took to the console as "<done> in <n>ms", e.g. "Tree layer built in 200ms", for
 * tuning in the browser (no logger port in the frontend). A job returning a promise is timed until it settles.
 */
export function logDuration<T>(done: string, job: () => T, detail?: (result: Awaited<T>) => string): T {
    const start = performance.now();
    const log = (result?: Awaited<T>): void => {
        const extra = detail && result !== undefined ? ` (${detail(result)})` : '';
        console.log(`${done} in ${Math.round(performance.now() - start)}ms${extra}`);
    };
    const result = job();
    if (result instanceof Promise) {
        return result.then(
            (value: Awaited<T>) => {
                log(value);
                return value;
            },
            (error: unknown) => {
                log();
                throw error;
            }
        ) as T;
    }
    log(result as Awaited<T>);
    return result;
}

/** "Trees layer" for the layer build kind `trees`, "Avalanche barriers layer" for `avalanche-barriers`. */
export function layerName(kind: string): string {
    const words = kind.replace(/-/g, ' ');
    return `${words.charAt(0).toUpperCase()}${words.slice(1)} layer`;
}
