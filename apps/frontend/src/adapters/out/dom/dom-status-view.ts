import type { StatusView } from '@/application/ports/status-view';

export class DomStatusView implements StatusView {
    constructor(
        private readonly statusElement: HTMLElement,
        private readonly attributionElement: HTMLElement
    ) {}

    showLoading(): void {
        this.statusElement.textContent = 'Loading terrain…';
        this.statusElement.hidden = false;
        this.statusElement.classList.remove('error');
    }

    showError(message: string): void {
        this.statusElement.textContent = message;
        this.statusElement.hidden = false;
        this.statusElement.classList.add('error');
    }

    showAttributions(attributions: string[]): void {
        this.statusElement.hidden = true;
        this.attributionElement.textContent = attributions.join(' · ');
    }
}
