export interface StatusView {
    showLoading(): void;
    showError(message: string): void;
    showAttributions(attributions: string[]): void;
}
