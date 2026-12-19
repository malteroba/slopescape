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

/**
 * The colours of the app (`apps/frontend/src/styles/base.css`). Without scripts the page cannot know the app's appearance
 * setting (FR-SET-006), so it follows the system.
 */
const STYLE = `
:root {
    color-scheme: light dark;
    --surface: #fff; --background: #eef4f6; --text: #10222e; --text-secondary: #526570; --accent: #0b5566; --divider: #dfe7eb;
    --shadow: 0 1px 3px rgb(16 34 46 / 16%), 0 4px 16px rgb(16 34 46 / 18%);
}
@media (prefers-color-scheme: dark) {
    :root {
        --surface: #18222f; --background: #0f1721; --text: #f1f6fb; --text-secondary: #a9b8c8; --accent: #a6dcff; --divider: #324152;
        --shadow: 0 1px 3px rgb(8 14 22 / 40%), 0 4px 18px rgb(8 14 22 / 40%);
    }
}
body {
    margin: 0; padding: 1rem; font-family: Roboto, system-ui, sans-serif; line-height: 1.6; overflow-wrap: break-word;
    color: var(--text); background: var(--background);
}
header, main { box-sizing: border-box; max-width: 46rem; margin: 0 auto; border-radius: 1rem; background: var(--surface); box-shadow: var(--shadow); }
header a { display: flex; align-items: center; gap: 0.75rem; padding: 0.6rem 1.25rem; border-radius: 1rem; font-weight: 600; text-decoration: none; color: var(--text); }
header img { width: 2.25rem; height: 2.25rem; }
header span { margin-left: auto; font-size: 0.9rem; font-weight: 400; color: var(--accent); }
main { margin-top: 0.5rem; padding: 1.5rem clamp(1.25rem, 5vw, 2.5rem) 2.5rem; }
h1 { margin: 0 0 1rem; font-size: clamp(1.5rem, 6vw, 1.9rem); line-height: 1.25; }
h2 { margin: 1.75rem 0 0.5rem; padding-top: 1.25rem; border-top: 1px solid var(--divider); font-size: 1.15rem; line-height: 1.35; }
h1 + h2 { margin-top: 0; }
h3 { margin: 1.5rem 0 0.5rem; font-size: 1rem; }
p, ul, ol { margin: 0.5rem 0; }
ul, ol { padding-left: 1.4rem; }
a { color: var(--accent); text-underline-offset: 0.15em; }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
code { padding: 0.1em 0.35em; border-radius: 0.35rem; font-size: 0.9em; background: var(--background); }
blockquote { margin: 1rem 0; padding: 0.1rem 1rem; border-radius: 0.75rem; color: var(--text-secondary); background: var(--background); }`;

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
<header><a href="/"><img src="/favicon.svg" alt="" />SlopeScape <span>Open map</span></a></header>
<main>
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
