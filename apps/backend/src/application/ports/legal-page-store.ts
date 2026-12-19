import type { LegalPageId } from '@/domain/legal-page';

/** The operator's legal pages as Markdown (ADR-0034). */
export interface LegalPageStore {
    /** The page's Markdown, or `undefined` if the operator has not provided it. */
    read(id: LegalPageId): Promise<string | undefined>;
}
