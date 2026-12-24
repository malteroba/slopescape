import type { LegalPageLink } from '@/domain/legal/legal-page';

/** Which legal pages the operator has provided (ADR-0034). */
export interface LegalPageRepository {
    list(): Promise<LegalPageLink[]>;
}
