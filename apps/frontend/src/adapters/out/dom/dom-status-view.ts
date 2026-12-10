import type { StatusView } from '@/application/ports/status-view';

export class DomStatusView implements StatusView {
    constructor(private readonly element: HTMLElement) {}

    showLoading(): void {
        this.element.textContent = 'Loading terrain…';
        this.element.classList.remove('error');
        this.element.hidden = false;
    }

    showError(message: string): void {
        this.element.textContent = message;
        this.element.classList.add('error');
        this.element.hidden = false;
    }

    hide(): void {
        this.element.hidden = true;
    }
}
