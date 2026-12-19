import type { LegalPageRepository } from '@/application/ports/legal-page-repository';
import type { LegalPagesView } from '@/application/ports/legal-pages-view';

/** Links the legal pages the operator has provided; none if the server cannot tell (FR-MENU-002, ADR-0034). */
export class ShowLegalPagesUseCase {
    constructor(
        private readonly repository: LegalPageRepository,
        private readonly view: LegalPagesView
    ) {}

    async execute(): Promise<void> {
        const pages = await this.repository.list().catch(() => []);
        this.view.showLegalPages(pages);
    }
}
