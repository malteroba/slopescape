export type LoadingSubject = 'terrain' | 'texture';

export interface StatusView {
    showLoading(subject: LoadingSubject): void;
    showError(message: string): void;
    hide(): void;
}
