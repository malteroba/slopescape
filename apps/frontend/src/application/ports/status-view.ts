export type LoadingSubject = 'ski-area' | 'terrain' | 'texture' | 'runs';

/**
 * Shows what is loading and errors. Several subjects can load at once (e.g. texture and runs): each `showLoading` is
 * ended by one `done` of the same subject; the status hides when nothing loads. An error stays until the next
 * `showLoading`.
 */
export interface StatusView {
    showLoading(subject: LoadingSubject): void;
    done(subject: LoadingSubject): void;
    showError(message: string): void;
}
