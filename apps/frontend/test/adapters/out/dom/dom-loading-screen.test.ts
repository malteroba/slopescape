// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomLoadingScreen } from '@/adapters/out/dom/dom-loading-screen';
import { StatusViews } from '@/adapters/out/dom/status-views';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

/** The screen shows its state after the current task. */
const settle = (): Promise<void> => Promise.resolve();

function screen(): { element: HTMLElement; view: DomLoadingScreen; visible: () => boolean } {
    const element = document.createElement('div');
    element.className = 'loading-start';
    return { element, view: new DomLoadingScreen(element), visible: () => !element.classList.contains('loading-hidden') };
}

describe('DomLoadingScreen (FR-SEARCH-015)', () => {
    it('stays while the app starts and goes when nothing loads then (start screen)', async () => {
        const { element, view, visible } = screen();
        expect(visible()).toBe(true);

        view.started();
        await settle();

        expect(visible()).toBe(false);
        expect(element.getAttribute('aria-busy')).toBe('false');
    });

    it('covers the start until the first ski area shows its terrain, without a gap between ski area and terrain', async () => {
        const { element, view, visible } = screen();
        view.showLoading('ski-area');
        view.started();
        view.done('ski-area');
        view.showLoading('terrain');
        await settle();
        expect(visible()).toBe(true);
        expect(element.classList.contains('loading-start')).toBe(true);

        view.done('terrain');
        await settle();

        expect(visible()).toBe(false);
        expect(element.classList.contains('loading-start')).toBe(false);
    });

    it('shows again over the shown ski area while another one loads', async () => {
        const { element, view, visible } = screen();
        view.started();
        await settle();

        view.showLoading('ski-area');
        await settle();

        expect(visible()).toBe(true);
        expect(element.classList.contains('loading-start')).toBe(false);
        expect(element.getAttribute('aria-busy')).toBe('true');
    });

    it('ignores the texture and the layers, which load over the shown terrain', async () => {
        const { view, visible } = screen();
        view.started();

        view.showLoading('texture');
        view.showLoading('runs');
        await settle();

        expect(visible()).toBe(false);
    });

    it('goes when the load ends with an error', async () => {
        const { view, visible } = screen();
        view.started();
        view.showLoading('terrain');

        view.showError();
        await settle();
        expect(visible()).toBe(true);
        view.done('terrain');
        await settle();
        expect(visible()).toBe(false);
    });
});

describe('StatusViews', () => {
    it('passes every status to all views', () => {
        const events: string[][] = [[], []];
        const recorder = (log: string[]): StatusView => ({
            showLoading: (subject: LoadingSubject) => void log.push(`loading:${subject}`),
            done: (subject: LoadingSubject) => void log.push(`done:${subject}`),
            showError: (message: string) => void log.push(`error:${message}`),
        });
        const views = new StatusViews(recorder(events[0]!), recorder(events[1]!));

        views.showLoading('terrain');
        views.showError('boom');
        views.done('terrain');

        expect(events).toEqual([
            ['loading:terrain', 'error:boom', 'done:terrain'],
            ['loading:terrain', 'error:boom', 'done:terrain'],
        ]);
    });
});
