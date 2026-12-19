import type { LegalPageStore } from '@/application/ports/legal-page-store';
import { LEGAL_PAGE_IDS, type LegalPageId } from '@/domain/legal-page';

/** The legal pages the operator has provided, in a fixed order; the menu links only these (FR-MENU-002). */
export class ListLegalPagesUseCase {
    constructor(private readonly store: LegalPageStore) {}

    async execute(): Promise<LegalPageId[]> {
        const present = await Promise.all(LEGAL_PAGE_IDS.map(async (id) => (await this.store.read(id)) !== undefined));
        return LEGAL_PAGE_IDS.filter((_, index) => present[index]);
    }
}
