/** `GET /api/v1/legal`: the legal pages the operator has provided (FR-MENU-002), served as HTML at `/legal/<id>`. */
export interface LegalPagesDto {
    /** IDs in a fixed order: `legal-notice`, `privacy`; missing pages are left out. */
    pages: string[];
}
