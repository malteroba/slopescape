/** The operator's legal pages (FR-MENU-002), linked only if the server has them (ADR-0034). */
export const LEGAL_PAGE_IDS = ['legal-notice', 'privacy'] as const;

export type LegalPageId = (typeof LEGAL_PAGE_IDS)[number];

export function isLegalPageId(value: string): value is LegalPageId {
    return (LEGAL_PAGE_IDS as readonly string[]).includes(value);
}
