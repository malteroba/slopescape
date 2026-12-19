import type { LegalPagesDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { LegalPageRepository } from '@/application/ports/legal-page-repository';
import { type LegalPageId, isLegalPageId } from '@/domain/legal-page';

/** `GET /api/v1/legal`; unknown page IDs are left out. */
export class HttpLegalPageRepository implements LegalPageRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async list(): Promise<LegalPageId[]> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/legal`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Legal pages'));
        }
        const { pages } = (await response.json()) as LegalPagesDto;
        return pages.filter(isLegalPageId);
    }
}
