import { describe, expect, it } from 'vitest';
import { ShowLegalPagesUseCase } from '@/application/usecases/show-legal-pages-use-case';
import type { LegalPageLink } from '@/domain/legal/legal-page';

describe('ShowLegalPagesUseCase (FR-MENU-002)', () => {
    const view = (): { shown: (readonly LegalPageLink[])[]; showLegalPages(pages: readonly LegalPageLink[]): void } => ({
        shown: [],
        showLegalPages(pages) {
            this.shown.push(pages);
        },
    });

    it('links the pages the operator has provided', async () => {
        const v = view();
        await new ShowLegalPagesUseCase({ list: () => Promise.resolve([{ id: 'privacy', url: '/legal/privacy' }]) }, v).execute();
        expect(v.shown).toEqual([[{ id: 'privacy', url: '/legal/privacy' }]]);
    });

    it('links none if the server cannot tell', async () => {
        const v = view();
        await new ShowLegalPagesUseCase({ list: () => Promise.reject(new Error('offline')) }, v).execute();
        expect(v.shown).toEqual([[]]);
    });
});
