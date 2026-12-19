import type { LegalPageStore } from '@/application/ports/legal-page-store';
import type { LegalPageId } from '@/domain/legal-page';

/** One legal page as Markdown, `undefined` if the operator has not provided it (FR-MENU-003). */
export class GetLegalPageUseCase {
    constructor(private readonly store: LegalPageStore) {}

    execute(id: LegalPageId): Promise<string | undefined> {
        return this.store.read(id);
    }
}
