export type LoadingSubject = 'ski-area' | 'terrain' | 'texture';

export interface StatusView {
    showLoading(subject: LoadingSubject): void;
    showError(message: string): void;
    hide(): void;
}
