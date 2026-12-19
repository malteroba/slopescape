import type { FastifyInstance } from 'fastify';
import { Marked } from 'marked';
import type { LegalPagesDto } from '@slopescape/contracts';
import type { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import type { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import { type LegalPageId, isLegalPageId } from '@/domain/legal-page';

export interface LegalPages {
    list: ListLegalPagesUseCase;
    get: GetLegalPageUseCase;
}

const FALLBACK_TITLES: Record<LegalPageId, string> = { 'legal-notice': 'Legal notice', 'privacy': 'Privacy' };

const STYLE = `
body { margin: 0; font-family: system-ui, sans-serif; line-height: 1.6; color: #202124; background: #f1f3f4; }
main { box-sizing: border-box; max-width: 44rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; }
h1 { margin: 0.5rem 0 1rem; font-size: 1.8rem; line-height: 1.25; }
h2 { margin: 2rem 0 0.5rem; font-size: 1.1rem; }
h3 { margin: 1.5rem 0 0.5rem; font-size: 1rem; }
p, ul, ol { margin: 0.5rem 0; }
a { color: #1a5fb4; }
.back { font-size: 0.9rem; }`;

const escapeHtml = (text: string): string =>
    text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The text of the first level-1 heading, else `fallback`. */
function titleOf(markdown: string, fallback: string): string {
    const heading = /^#[ \t]+(.+?)[ \t#]*$/m.exec(markdown);
    return heading?.[1] ?? fallback;
}

/**
 * The operator's Markdown as a plain page without the app's scripts (FR-MENU-003). The Markdown is trusted like the
 * server's configuration: it comes from the operator's directory, so HTML in it is passed through.
 */
export function renderLegalPage(id: LegalPageId, markdown: string): string {
    const body = new Marked({ async: false }).parse(markdown) as string;
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escapeHtml(titleOf(markdown, FALLBACK_TITLES[id]))} – SlopeScape</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="back"><a href="/">← SlopeScape</a></p>
${body}
</main>
</body>
</html>
`;
}

/**
 * `GET /api/v1/legal` lists the provided pages with their links, `GET /legal/<id>` serves one as HTML or redirects to
 * the operator's URL (ADR-0034).
 */
export function registerLegalRoutes(app: FastifyInstance, pages: LegalPages): void {
    app.get('/api/v1/legal', async (_request, reply): Promise<LegalPagesDto> => {
        // the operator may add or remove a page at any time
        void reply.header('Cache-Control', 'no-cache');
        const list = await pages.list.execute();
        return { pages: list.map((page) => ({ id: page.id, url: 'externalUrl' in page ? page.externalUrl : `/legal/${page.id}` })) };
    });

    app.get<{ Params: { id: string } }>('/legal/:id', async (request, reply) => {
        const { id } = request.params;
        const page = isLegalPageId(id) ? await pages.get.execute(id) : undefined;
        if (page === undefined) {
            return reply.code(404).type('text/plain; charset=utf-8').send('Not found');
        }
        // a page hosted elsewhere: old links and bookmarks still lead there
        if ('externalUrl' in page) return reply.redirect(page.externalUrl, 302);
        return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(renderLegalPage(page.id, page.markdown));
    });
}
