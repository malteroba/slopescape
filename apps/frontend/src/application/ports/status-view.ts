export interface StatusView {
    showLoading(): void;
    showError(message: string): void;
    hide(): void;
}
