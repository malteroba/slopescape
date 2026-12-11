import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

const LOADING_TEXT: Record<LoadingSubject, string> = {
    'ski-area': 'Loading ski area…',
    'terrain': 'Loading terrain…',
    'texture': 'Loading texture…',
};

export class DomStatusView implements StatusView {
    constructor(private readonly element: HTMLElement) {}

    showLoading(subject: LoadingSubject): void {
        this.element.textContent = LOADING_TEXT[subject];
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
