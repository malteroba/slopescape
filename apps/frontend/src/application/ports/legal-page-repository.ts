import type { LegalPageId } from '@/domain/legal-page';

/** Which legal pages the operator has provided (ADR-0034). */
export interface LegalPageRepository {
    list(): Promise<LegalPageId[]>;
}
