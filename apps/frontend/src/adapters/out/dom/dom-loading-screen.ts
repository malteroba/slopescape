import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

/** Subjects the loading screen waits for: until the terrain shows there is nothing to look at (FR-SEARCH-015). */
const COVERED: ReadonlySet<LoadingSubject> = new Set(['ski-area', 'terrain']);

/**
 * A small card with the app icon and a spinner in the middle of the 3D view (FR-SEARCH-015), in `index.html` so it shows
 * before the app's code has loaded. It stays while the app starts and while a ski area or region loads until its
 * terrain is shown; when another ski area is opened, the old one stays visible behind it. The status line says what
 * is loading; the texture and the layers load without the screen.
 */
export class DomLoadingScreen implements StatusView {
    private starting = true;
    private loading: LoadingSubject[] = [];
    private renderPending = false;

    constructor(private readonly element: HTMLElement) {}

    /** The app has started; until then the screen shows whatever loads. */
    started(): void {
        this.starting = false;
        this.render();
    }

    showLoading(subject: LoadingSubject): void {
        if (!COVERED.has(subject)) return;
        this.loading.push(subject);
        this.render();
    }

    done(subject: LoadingSubject): void {
        const index = this.loading.lastIndexOf(subject);
        if (index < 0) return;
        this.loading.splice(index, 1);
        this.render();
    }

    showError(): void {
        // errors are shown by the status line; the screen goes with the load that failed (its `done`)
    }

    /**
     * Shows the state once the current task is done: opening a ski area ends `ski-area` just before it starts
     * `terrain`, which must not end the start screen.
     */
    private render(): void {
        if (this.renderPending) return;
        this.renderPending = true;
        queueMicrotask(() => {
            this.renderPending = false;
            this.apply();
        });
    }

    private apply(): void {
        const visible = this.starting || this.loading.length > 0;
        // the start covers the empty page; later loads keep the shown ski area visible behind the card
        if (!visible) this.element.classList.remove('loading-start');
        this.element.classList.toggle('loading-hidden', !visible);
        this.element.setAttribute('aria-busy', String(visible));
    }
}
