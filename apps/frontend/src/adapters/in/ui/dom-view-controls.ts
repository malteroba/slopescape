import type { ResetViewUseCase } from '@/application/usecases/reset-view-use-case';

/** Binds the on-screen view buttons to their use cases. */
export class DomViewControls {
    constructor(
        private readonly resetButton: HTMLButtonElement,
        private readonly resetView: Pick<ResetViewUseCase, 'execute'>
    ) {}

    start(): void {
        this.resetButton.addEventListener('click', () => this.resetView.execute());
    }
}
