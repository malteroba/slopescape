// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomLoadingScreen } from '@/adapters/out/dom/dom-loading-screen';
import { StatusViews } from '@/adapters/out/dom/status-views';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';
import type { SkiArea } from '@/domain/ski-area';

/** The screen shows its state after the current task. */
const settle = (): Promise<void> => Promise.resolve();

function screen(): { element: HTMLElement; view: DomLoadingScreen; visible: () => boolean } {
    const element = document.createElement('div');
    element.className = 'loading-start';
    element.innerHTML = '<div class="loading-card">start state from index.html</div>';
    return { element, view: new DomLoadingScreen(element), visible: () => !element.classList.contains('loading-hidden') };
}

const area: SkiArea = {
    id: 'osm-relation-1',
    name: 'Damüls-Mellau',
    country: 'Austria',
    countryCode: 'AT',
    region: 'Vorarlberg',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
};

/** Each step's label, state class and state text, e.g. `Terrain now ''`. */
const steps = (element: HTMLElement): string[] =>
    [...element.querySelectorAll('.loading-step')].map(
        (step) =>
            `${step.querySelector('.loading-step-label')!.textContent} ${step.className.replace('loading-step loading-step-', '')} '${step.querySelector('.loading-step-state')!.textContent}'`
    );
const text = (element: HTMLElement, selector: string): string | null => element.querySelector(selector)!.textContent;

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

describe('DomLoadingScreen steps (FR-SEARCH-015, design F2)', () => {
    it('starts with the app name and no steps', async () => {
        const { element } = screen();
        await settle();

        expect(text(element, '.loading-title')).toBe('SlopeScape');
        expect(text(element, '.loading-subtitle')).toBe('Starting…');
        expect(element.querySelector<HTMLElement>('.loading-steps')!.hidden).toBe(true);
        expect(element.querySelector('.loading-badge svg')).not.toBeNull();
    });

    it('walks through ski area, terrain and 3D model, naming the ski area once it is known', async () => {
        const { element, view } = screen();
        view.started();
        view.showLoading('ski-area');
        await settle();
        expect(text(element, '.loading-title')).toBe('Ski area');
        expect(steps(element)).toEqual(["Ski area now ''", "Terrain todo 'Next'", "3D model todo ''"]);
        expect(text(element, '.loading-count')).toBe('Step 1 of 3');
        expect(element.querySelector<HTMLElement>('.loading-bar-fill')!.style.width).toBe('16.7%');

        view.done('ski-area');
        view.showSkiArea(area);
        view.showLoading('terrain');
        await settle();
        expect(text(element, '.loading-title')).toBe('Damüls-Mellau');
        expect(text(element, '.loading-subtitle')).toBe('Vorarlberg, Austria');
        expect(steps(element)).toEqual(["Ski area done 'Done'", "Terrain now ''", "3D model todo 'Next'"]);
        expect(text(element, '.loading-count')).toBe('Step 2 of 3');

        view.showLoading('model');
        view.done('terrain');
        await settle();
        expect(steps(element)).toEqual(["Ski area done 'Done'", "Terrain done 'Done'", "3D model now ''"]);
        expect(element.querySelector('.loading-step-now .loading-spinner')).not.toBeNull();
        expect(element.querySelector<HTMLElement>('.loading-bar-fill')!.style.width).toBe('83.3%');
    });

    it('lists no ski-area step for a region without ski area', async () => {
        const { element, view } = screen();
        view.started();
        view.showSkiArea(undefined);
        view.showLoading('terrain');
        await settle();

        expect(text(element, '.loading-title')).toBe('Region');
        expect(steps(element)).toEqual(["Terrain now ''", "3D model todo 'Next'"]);
        expect(text(element, '.loading-count')).toBe('Step 1 of 2');
    });

    it('forgets the previous ski area when another one is opened', async () => {
        const { element, view } = screen();
        view.started();
        view.showLoading('ski-area');
        view.showSkiArea(area);
        view.done('ski-area');
        view.showLoading('terrain');
        view.showLoading('model');
        view.done('terrain');
        view.done('model');
        await settle();

        view.showLoading('ski-area');
        await settle();

        expect(text(element, '.loading-title')).toBe('Ski area');
        expect(steps(element)).toEqual(["Ski area now ''", "Terrain todo 'Next'", "3D model todo ''"]);
    });

    it('leaves the texture and the layers out', async () => {
        const { element, view } = screen();
        view.started();
        view.showLoading('terrain');
        view.showLoading('texture');
        view.showLoading('runs');
        await settle();

        expect(steps(element)).toEqual(["Terrain now ''", "3D model todo 'Next'"]);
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
