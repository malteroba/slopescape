/** A window with a URL and a history that records every replaced entry. */
export class FakeUrlWindow {
    readonly location: { href: string };
    readonly replaced: string[] = [];
    readonly history = {
        state: null,
        replaceState: (_state: unknown, _title: string, url: URL | string): void => {
            this.location.href = String(url);
            this.replaced.push(String(url));
        },
    };

    constructor(href: string) {
        this.location = { href };
    }

    /** As the part of `Window` the URL adapters use. */
    get asWindow(): Pick<Window, 'location' | 'history'> {
        return this as unknown as Pick<Window, 'location' | 'history'>;
    }
}
