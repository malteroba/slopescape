import { describe, expect, it } from 'vitest';
import { HttpLegalPageRepository } from '@/adapters/out/http/http-legal-page-repository';
import type { FetchFn } from '@/adapters/out/http/http-support';

describe('HttpLegalPageRepository (ADR-0034)', () => {
    it('lists the known pages from GET /api/v1/legal', async () => {
        const urls: string[] = [];
        const fetchFn: FetchFn = (url) => {
            urls.push(url);
            return Promise.resolve(Response.json({ pages: ['legal-notice', 'imprint-v2', 'privacy'] }));
        };

        expect(await new HttpLegalPageRepository('http://api', fetchFn).list()).toEqual(['legal-notice', 'privacy']);
        expect(urls).toEqual(['http://api/api/v1/legal']);
    });

    it('fails on an error response', async () => {
        const fetchFn: FetchFn = () => Promise.resolve(new Response('', { status: 500 }));

        await expect(new HttpLegalPageRepository('', fetchFn).list()).rejects.toThrow('Legal pages request failed with HTTP 500');
    });
});
