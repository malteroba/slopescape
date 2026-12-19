/** `GET /api/v1/legal`: the legal pages the operator has provided (FR-MENU-002, ADR-0034). */
export interface LegalPagesDto {
    /** In a fixed order: `legal-notice`, `privacy`; missing pages are left out. */
    pages: LegalPageLinkDto[];
}

export interface LegalPageLinkDto {
    id: string;
    /** The operator's URL (`LEGAL_NOTICE_URL`, `PRIVACY_URL`), else `/legal/<id>`, rendered from Markdown. */
    url: string;
}
