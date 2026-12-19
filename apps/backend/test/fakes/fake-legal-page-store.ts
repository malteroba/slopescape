import type { LegalPageStore } from '@/application/ports/legal-page-store';
import type { LegalPageId } from '@/domain/legal-page';

/** Legal pages in memory, set per test. */
export class FakeLegalPageStore implements LegalPageStore {
    readonly pages = new Map<LegalPageId, string>();

    read(id: LegalPageId): Promise<string | undefined> {
        return Promise.resolve(this.pages.get(id));
    }
}
