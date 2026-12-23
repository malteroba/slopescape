import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

/** Passes every status to all views, e.g. the status line and the progress in the ski-area card. */
export class StatusViews implements StatusView {
    private readonly views: readonly StatusView[];

    constructor(...views: StatusView[]) {
        this.views = views;
    }

    showLoading(subject: LoadingSubject): void {
        for (const view of this.views) view.showLoading(subject);
    }

    done(subject: LoadingSubject): void {
        for (const view of this.views) view.done(subject);
    }

    showError(message: string): void {
        for (const view of this.views) view.showError(message);
    }
}
