import type { LegalPagesDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { LegalPageRepository } from '@/application/ports/legal-page-repository';
import { type LegalPageLink, isLegalPageId } from '@/domain/legal/legal-page';

/** `GET /api/v1/legal`; unknown page IDs are left out, links on the server get the API's base URL. */
export class HttpLegalPageRepository implements LegalPageRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async list(): Promise<LegalPageLink[]> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/legal`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Legal pages'));
        }
        const { pages } = (await response.json()) as LegalPagesDto;
        return pages.flatMap(({ id, url }) =>
            isLegalPageId(id) ? [{ id, url: url.startsWith('/') ? `${this.baseUrl}${url}` : url }] : []
        );
    }
}
