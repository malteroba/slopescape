import type { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { LEGAL_PAGE_IDS, type LegalPage } from '@/domain/legal-page';

/** The legal pages the operator has provided (URL or Markdown), in a fixed order; the menu links only these (FR-MENU-002). */
export class ListLegalPagesUseCase {
    constructor(private readonly pages: Pick<GetLegalPageUseCase, 'execute'>) {}

    async execute(): Promise<LegalPage[]> {
        const pages = await Promise.all(LEGAL_PAGE_IDS.map((id) => this.pages.execute(id)));
        return pages.filter((page) => page !== undefined);
    }
}
