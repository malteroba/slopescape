/**
 * Pages a public instance needs by law (FR-MENU-002/003): the legal notice (Impressum, § 5 DDG) and the privacy
 * policy (DSGVO). Their text comes from the operator, so a self-hosted instance shows its own (ADR-0034).
 */
export const LEGAL_PAGE_IDS = ['legal-notice', 'privacy'] as const;

export type LegalPageId = (typeof LEGAL_PAGE_IDS)[number];

export function isLegalPageId(value: string): value is LegalPageId {
    return (LEGAL_PAGE_IDS as readonly string[]).includes(value);
}
