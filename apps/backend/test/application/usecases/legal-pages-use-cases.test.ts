import { describe, expect, it } from 'vitest';
import { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import { FakeLegalPageStore } from '~/fakes/fake-legal-page-store';

describe('legal pages (FR-MENU-002/003)', () => {
    it('lists the provided pages in a fixed order', async () => {
        const store = new FakeLegalPageStore();
        const list = new ListLegalPagesUseCase(store);
        expect(await list.execute()).toEqual([]);

        store.pages.set('privacy', '# Datenschutz');
        expect(await list.execute()).toEqual(['privacy']);

        store.pages.set('legal-notice', '# Impressum');
        expect(await list.execute()).toEqual(['legal-notice', 'privacy']);
    });

    it("gets a page's Markdown, undefined without one", async () => {
        const store = new FakeLegalPageStore();
        store.pages.set('legal-notice', '# Impressum');
        const get = new GetLegalPageUseCase(store);

        expect(await get.execute('legal-notice')).toBe('# Impressum');
        expect(await get.execute('privacy')).toBeUndefined();
    });
});
