import type { LegalPageStore } from '@/application/ports/legal-page-store';
import type { LegalPage, LegalPageId, LegalPageUrls } from '@/domain/legal-page';

/**
 * One legal page: the operator's URL if configured, else the Markdown from the store, `undefined` without either
 * (FR-MENU-003, ADR-0034).
 */
export class GetLegalPageUseCase {
    constructor(
        private readonly store: LegalPageStore,
        private readonly urls: LegalPageUrls = {}
    ) {}

    async execute(id: LegalPageId): Promise<LegalPage | undefined> {
        const externalUrl = this.urls[id];
        if (externalUrl !== undefined) return { id, externalUrl };
        const markdown = await this.store.read(id);
        return markdown === undefined ? undefined : { id, markdown };
    }
}
