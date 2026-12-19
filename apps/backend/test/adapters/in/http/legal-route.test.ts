import { afterEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerLegalRoutes, renderLegalPage } from '@/adapters/in/http/legal-route';
import { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import { FakeLegalPageStore } from '~/fakes/fake-legal-page-store';

describe('legal routes (FR-MENU-002/003, ADR-0034)', () => {
    let app: FastifyInstance;

    const setup = (): FakeLegalPageStore => {
        const store = new FakeLegalPageStore();
        app = Fastify();
        registerLegalRoutes(app, { list: new ListLegalPagesUseCase(store), get: new GetLegalPageUseCase(store) });
        return store;
    };

    afterEach(() => app.close());

    it('lists the provided pages', async () => {
        const store = setup();
        store.pages.set('privacy', '# Datenschutzerklärung');

        const response = await app.inject({ url: '/api/v1/legal' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('no-cache');
        expect(response.json()).toEqual({ pages: ['privacy'] });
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
