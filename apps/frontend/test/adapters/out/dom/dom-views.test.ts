// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomAttributionView } from '@/adapters/out/dom/dom-attribution-view';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';

describe('DomStatusView', () => {
    it('shows loading, errors and hides itself', () => {
        const element = document.createElement('div');
        const view = new DomStatusView(element);

        view.showLoading('terrain');
        expect(element.hidden).toBe(false);
        expect(element.textContent).toBe('Loading terrain…');

        view.showError('boom');
        expect(element.textContent).toBe('boom');
        expect(element.classList.contains('error')).toBe(true);

        view.showLoading('texture');
        expect(element.textContent).toBe('Loading texture…');
        expect(element.classList.contains('error')).toBe(false);

        view.hide();
        expect(element.hidden).toBe(true);
    });
});

describe('DomAttributionView', () => {
    it('joins all attributions', () => {
        const element = document.createElement('div');

        new DomAttributionView(element).showAttributions(['A', 'B']);

        expect(element.textContent).toBe('A · B');
    });
});
