// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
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
        view.done('terrain');
        expect(element.textContent).toBe('boom');
        expect(element.classList.contains('error')).toBe(true);

        view.clearError();
        expect(element.hidden).toBe(true);
        expect(element.classList.contains('error')).toBe(false);
        view.showError('boom');

        view.showLoading('texture');
        expect(element.textContent).toBe('Loading texture…');
        expect(element.classList.contains('error')).toBe(false);

        view.done('texture');
        expect(element.hidden).toBe(true);
    });

    it('keeps showing what still loads when several subjects load at once', () => {
        const element = document.createElement('div');
        const view = new DomStatusView(element);

        view.showLoading('texture');
        view.showLoading('runs');
        expect(element.textContent).toBe('Loading runs…');

        view.done('runs');
        expect(element.textContent).toBe('Loading texture…');

        view.showLoading('runs');
        view.done('texture');
        expect(element.textContent).toBe('Loading runs…');

        view.done('runs');
        expect(element.hidden).toBe(true);
    });
});

describe('DomAttributionView', () => {
    let bar: HTMLElement;
    let list: HTMLElement;
    let opened: number;
    let view: DomAttributionView;

    beforeEach(() => {
        bar = document.createElement('div');
        list = document.createElement('ul');
        opened = 0;
        view = new DomAttributionView(bar, list, () => void opened++);
    });

    it('joins the attributions for the map and lists the others in the About dialog (FR-ATTR-001)', () => {
        view.showAttributions({ onMap: ['A', 'B'], about: ['C', 'D'] });

        expect(bar.textContent).toBe('A · B · More data sources');
        expect([...list.children].map((item) => item.textContent)).toEqual(['C', 'D']);
        bar.querySelector('button')!.click();
        expect(opened).toBe(1);
    });

    it('is empty without attributions', () => {
        view.showAttributions({ onMap: ['A'], about: ['C'] });
        view.showAttributions({ onMap: [], about: [] });

        expect(bar.childNodes).toHaveLength(0);
        expect(list.childNodes).toHaveLength(0);
    });

    it('links URLs and the names whose terms ask for a link', () => {
        view.showAttributions({
            onMap: ['Datenquelle: https://basemap.at (CC BY 4.0)', '© OpenStreetMap contributors <b>x</b>'],
            about: [],
        });

        expect(bar.textContent).toBe('Datenquelle: basemap.at (CC BY 4.0) · © OpenStreetMap contributors <b>x</b>');
        expect([...bar.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
            ['basemap.at', 'https://basemap.at'],
            ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
            ['OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
        ]);
    });
});
