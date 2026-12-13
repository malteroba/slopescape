export type UrlWindow = Pick<Window, 'location' | 'history'>;

/** The value of the query parameter `name` of the current URL, `null` if it is missing. */
export function readParam(window: UrlWindow, name: string): string | null {
    return new URL(window.location.href).searchParams.get(name);
}

/**
 * Sets the query parameter `name` (`undefined`: removes it) and replaces the history entry, so back/forward still step
 * between ski areas; the other parameters are kept, and an unchanged URL is left alone.
 */
export function replaceParam(window: UrlWindow, name: string, value: string | undefined): void {
    const url = new URL(window.location.href);
    if (value === undefined) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
}
