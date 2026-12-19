import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerLegalRoutes, renderLegalPage } from '@/adapters/in/http/legal-route';
import { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import type { LegalPageUrls } from '@/domain/legal-page';
import { FakeLegalPageStore } from '~/fakes/fake-legal-page-store';

describe('legal routes (FR-MENU-002/003, ADR-0034)', () => {
    let app: FastifyInstance;

    const setup = (urls: LegalPageUrls = {}): FakeLegalPageStore => {
        const store = new FakeLegalPageStore();
        const get = new GetLegalPageUseCase(store, urls);
        app = Fastify();
        registerLegalRoutes(app, { list: new ListLegalPagesUseCase(get), get });
        return store;
    };

    afterEach(() => app.close());

    it('lists the provided pages', async () => {
        const store = setup();
        store.pages.set('privacy', '# Datenschutzerklärung');

        const response = await app.inject({ url: '/api/v1/legal' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('no-cache');
        expect(response.json()).toEqual({ pages: [{ id: 'privacy', url: '/legal/privacy' }] });
    });

    it("links and redirects to the operator's URL, which takes precedence over the file", async () => {
        const store = setup({ 'legal-notice': 'https://example.org/impressum' });
        store.pages.set('legal-notice', '# Impressum');
        store.pages.set('privacy', '# Datenschutzerklärung');

        expect((await app.inject({ url: '/api/v1/legal' })).json()).toEqual({
            pages: [
                { id: 'legal-notice', url: 'https://example.org/impressum' },
                { id: 'privacy', url: '/legal/privacy' },
            ],
        });
        const response = await app.inject({ url: '/legal/legal-notice' });
        expect(response.statusCode).toBe(302);
        expect(response.headers.location).toBe('https://example.org/impressum');
    });

    it('serves a page as HTML, titled by its first heading', async () => {
        const store = setup();
        store.pages.set('legal-notice', '# Impressum\n\nMax Mustermann  \nc/o Service, **Musterstraße 1**');

        const response = await app.inject({ url: '/legal/legal-notice' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
        expect(response.body).toContain('<title>Impressum – SlopeScape</title>');
        expect(response.body).toContain('<h1>Impressum</h1>');
        expect(response.body).toContain('<strong>Musterstraße 1</strong>');
        expect(response.body).not.toContain('<script');
    });

    it('links back to the app and has light and dark colours', () => {
        const page = renderLegalPage('privacy', '# Datenschutz');

        expect(page).toContain('<header><a href="/">');
        expect(page).toContain('color-scheme: light dark');
        expect(page).toContain('@media (prefers-color-scheme: dark)');
    });

    it('answers 404 for a missing or unknown page', async () => {
        setup();

        expect((await app.inject({ url: '/legal/privacy' })).statusCode).toBe(404);
        expect((await app.inject({ url: '/legal/secrets' })).statusCode).toBe(404);
    });

    it('falls back to a title by ID and escapes the heading', () => {
        expect(renderLegalPage('privacy', 'Kein Titel')).toContain('<title>Privacy – SlopeScape</title>');
        expect(renderLegalPage('privacy', '# A <b> & B')).toContain('<title>A &lt;b&gt; &amp; B – SlopeScape</title>');
    });
});
