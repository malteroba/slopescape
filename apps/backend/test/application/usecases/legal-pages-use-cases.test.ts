import { describe, expect, it } from 'vitest';
import { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import { FakeLegalPageStore } from '~/fakes/fake-legal-page-store';

describe('legal pages (FR-MENU-002/003, ADR-0034)', () => {
    it('lists the provided pages in a fixed order', async () => {
        const store = new FakeLegalPageStore();
        const list = new ListLegalPagesUseCase(new GetLegalPageUseCase(store));
        expect(await list.execute()).toEqual([]);

        store.pages.set('privacy', '# Datenschutz');
        expect(await list.execute()).toEqual([{ id: 'privacy', markdown: '# Datenschutz' }]);

        store.pages.set('legal-notice', '# Impressum');
        expect((await list.execute()).map((page) => page.id)).toEqual(['legal-notice', 'privacy']);
    });

    it("gets a page's Markdown, undefined without one", async () => {
        const store = new FakeLegalPageStore();
        store.pages.set('legal-notice', '# Impressum');
        const get = new GetLegalPageUseCase(store);

        expect(await get.execute('legal-notice')).toEqual({ id: 'legal-notice', markdown: '# Impressum' });
        expect(await get.execute('privacy')).toBeUndefined();
    });

    it("prefers the operator's URL to the Markdown file", async () => {
        const store = new FakeLegalPageStore();
        store.pages.set('privacy', '# Datenschutz');
        const get = new GetLegalPageUseCase(store, { privacy: 'https://example.org/privacy' });

        expect(await get.execute('privacy')).toEqual({ id: 'privacy', externalUrl: 'https://example.org/privacy' });
        expect(await new ListLegalPagesUseCase(get).execute()).toEqual([{ id: 'privacy', externalUrl: 'https://example.org/privacy' }]);
    });
});
