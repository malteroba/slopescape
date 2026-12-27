import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

const LOADING_TEXT: Record<LoadingSubject, string> = {
    'ski-area': 'Loading ski area…',
    'terrain': 'Loading terrain…',
    'model': 'Building 3D model…',
    'texture': 'Loading texture…',
    'runs': 'Loading runs…',
};

/** One status line: an error, else the latest subject still loading, else hidden. */
export class DomStatusView implements StatusView {
    /** Subjects loading, in the order they started; a subject started twice is listed twice. */
    private loading: LoadingSubject[] = [];
    private error: string | undefined;

    constructor(private readonly element: HTMLElement) {}

    showLoading(subject: LoadingSubject): void {
        this.loading.push(subject);
        this.error = undefined;
        this.render();
    }

    done(subject: LoadingSubject): void {
        const index = this.loading.lastIndexOf(subject);
        if (index >= 0) this.loading.splice(index, 1);
        this.render();
    }

    showError(message: string): void {
        this.error = message;
        this.render();
    }

    clearError(): void {
        this.error = undefined;
        this.render();
    }

    private render(): void {
        const latest = this.loading.at(-1);
        this.element.textContent = this.error ?? (latest ? LOADING_TEXT[latest] : '');
        this.element.classList.toggle('error', this.error !== undefined);
        this.element.hidden = this.error === undefined && latest === undefined;
    }
}
