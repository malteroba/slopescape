import type { LegalPageLink } from '@/domain/legal/legal-page';

/** Links the given legal pages and hides the links of the others (FR-MENU-002). */
export interface LegalPagesView {
    showLegalPages(pages: readonly LegalPageLink[]): void;
}
