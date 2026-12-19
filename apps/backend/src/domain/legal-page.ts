/**
 * Pages a public instance needs by law (FR-MENU-002/003): the legal notice (Impressum, § 5 DDG) and the privacy
 * policy (DSGVO). Their text comes from the operator, so a self-hosted instance shows its own (ADR-0034).
 */
export const LEGAL_PAGE_IDS = ['legal-notice', 'privacy'] as const;

export type LegalPageId = (typeof LEGAL_PAGE_IDS)[number];

/** Where a legal page lives: on another site the operator named (by URL), or in the operator's Markdown. */
export type LegalPage = { id: LegalPageId; externalUrl: string } | { id: LegalPageId; markdown: string };

/** URLs of legal pages the operator hosts elsewhere; they take precedence over Markdown files (ADR-0034). */
export type LegalPageUrls = Partial<Record<LegalPageId, string>>;

export function isLegalPageId(value: string): value is LegalPageId {
    return (LEGAL_PAGE_IDS as readonly string[]).includes(value);
}
