// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomLoadingProgress, type LoadingKind } from '@/adapters/out/dom/dom-loading-progress';
import { StatusViews } from '@/adapters/out/dom/status-views';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';

/** The progress shows its state after the current task. */
const settle = (): Promise<void> => Promise.resolve();

function progress(): { element: HTMLElement; view: DomLoadingProgress; changes: (LoadingKind | undefined)[] } {
    const changes: (LoadingKind | undefined)[] = [];
    const view = new DomLoadingProgress(document, (kind) => void changes.push(kind));
    return { element: view.element, view, changes };
}

/** Each step's label, state class and state text, e.g. `Terrain now ''`. */
const steps = (element: HTMLElement): string[] =>
    [...element.querySelectorAll('.loading-step')].map(
        (step) =>
            `${step.querySelector('.loading-step-label')!.textContent} ${step.className.replace('loading-step loading-step-', '')} '${step.querySelector('.loading-step-state')!.textContent}'`
    );
const text = (element: HTMLElement, selector: string): string | null => element.querySelector(selector)!.textContent;

describe('DomLoadingProgress (FR-SEARCH-017)', () => {
    it('reports a ski area from its look-up until its terrain shows, without a gap between ski area and terrain', async () => {
        const { view, changes } = progress();
        view.showLoading('ski-area');
        await settle();
        expect(changes).toEqual(['ski-area']);

        view.done('ski-area');
        view.showLoading('terrain');
        await settle();
        view.showLoading('model');
        view.done('terrain');
        await settle();
        expect(changes).toEqual(['ski-area']);

        view.done('model');
        await settle();
        expect(changes).toEqual(['ski-area', undefined]);
    });

    it('reports a region without ski area', async () => {
        const { view, changes } = progress();
        view.showLoading('terrain');
        await settle();

        expect(changes).toEqual(['region']);
    });

    it('ignores the texture and the layers, which load over the shown terrain', async () => {
        const { view, changes } = progress();
        view.showLoading('texture');
        view.showLoading('runs');
        await settle();

        expect(changes).toEqual([]);
    });

    it('ends with the load that failed', async () => {
        const { view, changes } = progress();
        view.showLoading('terrain');
        view.showError();
        await settle();
        view.done('terrain');
        await settle();

        expect(changes).toEqual(['region', undefined]);
    });

    it('walks through ski area, terrain and 3D model (design F2)', async () => {
        const { element, view } = progress();
        view.showLoading('ski-area');
        await settle();
        expect(steps(element)).toEqual(["Ski area now ''", "Terrain todo 'Next'", "3D model todo ''"]);
        expect(text(element, '.loading-count')).toBe('Step 1 of 3');
        expect(element.querySelector<HTMLElement>('.loading-bar-fill')!.style.width).toBe('16.7%');

        view.done('ski-area');
        view.showLoading('terrain');
        await settle();
        expect(steps(element)).toEqual(["Ski area done 'Done'", "Terrain now ''", "3D model todo 'Next'"]);
        expect(text(element, '.loading-count')).toBe('Step 2 of 3');

        view.showLoading('model');
        view.done('terrain');
        await settle();
        expect(steps(element)).toEqual(["Ski area done 'Done'", "Terrain done 'Done'", "3D model now ''"]);
        expect(element.querySelector('.loading-step-now .loading-spinner')).not.toBeNull();
        expect(element.querySelector<HTMLElement>('.loading-bar-fill')!.style.width).toBe('83.3%');
    });

    it('lists no ski-area step for a region, and leaves the texture and the layers out', async () => {
        const { element, view } = progress();
        view.showLoading('terrain');
        view.showLoading('texture');
        view.showLoading('runs');
        await settle();

        expect(steps(element)).toEqual(["Terrain now ''", "3D model todo 'Next'"]);
        expect(text(element, '.loading-count')).toBe('Step 1 of 2');
    });

    it('starts over when another ski area is opened', async () => {
        const { element, view, changes } = progress();
        view.showLoading('ski-area');
        view.done('ski-area');
        view.showLoading('terrain');
        await settle();

        view.showLoading('ski-area');
        await settle();

        expect(steps(element)).toEqual(["Ski area now ''", "Terrain now ''", "3D model todo 'Next'"]);
        expect(changes).toEqual(['ski-area']);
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
