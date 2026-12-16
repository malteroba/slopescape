// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomFeatureDetailsView } from '@/adapters/out/dom/dom-feature-details-view';
import type { FeatureInfo } from '@/domain/feature-info';

const run: FeatureInfo = {
    kind: 'run',
    icon: 'run',
    title: 'Panorama',
    subtitle: 'Easy / Intermediate · 1.8 km',
    category: 'Run · Easy / Intermediate',
    colors: [0xd22d2d, 0x2d6ed2],
    facts: [
        { icon: 'number', label: 'Number', value: '10c' },
        { icon: 'length', label: 'Length', value: '1.8 km' },
    ],
};

function setup(): { element: HTMLElement; view: DomFeatureDetailsView; closed: string[] } {
    const element = document.createElement('section');
    document.body.replaceChildren(element);
    const closed: string[] = [];
    return { element, view: new DomFeatureDetailsView(element, () => closed.push('closed')), closed };
}

describe('DomFeatureDetailsView (FR-FEAT-008)', () => {
    it('starts hidden', () => {
        expect(setup().element.hidden).toBe(true);
    });

    it('shows title, category, one badge per colour (the first with the pin icon) and the facts with icons', () => {
        const { element, view } = setup();

        view.show(run);

        expect(element.hidden).toBe(false);
        expect(element.querySelector('h2')!.textContent).toBe('Panorama');
        expect(element.querySelector('.card-subtitle')!.textContent).toBe('Run · Easy / Intermediate');
        expect(element.querySelector('.feature-swatches')!.classList.contains('several')).toBe(true);
        expect([...element.querySelectorAll<HTMLElement>('.feature-swatch')].map((dot) => dot.style.getPropertyValue('--i'))).toEqual([
            '0',
            '1',
        ]);
        expect(element.querySelectorAll('.feature-swatch svg.icon')).toHaveLength(1);
        expect(element.querySelector('.feature-swatch')!.querySelector('svg.icon')).not.toBeNull();
        expect([...element.querySelectorAll('dt')].map((term) => term.textContent)).toEqual(['Number', 'Length']);
        expect(element.querySelectorAll('dt svg.icon path')).toHaveLength(2);
        expect(element.querySelector('.card-close svg.icon')).not.toBeNull();
        expect([...element.querySelectorAll('dd')].map((value) => value.textContent)).toEqual(['10c', '1.8 km']);
    });

    it('replaces the content when another feature is shown and leaves out an empty list', () => {
        const { element, view } = setup();
        view.show(run);

        view.show({ ...run, title: 'Uga', colors: [0x222222], facts: [] });

        expect(element.querySelector('h2')!.textContent).toBe('Uga');
        expect(element.querySelector('.feature-swatches')!.classList.contains('several')).toBe(false);
        expect(element.querySelector('dl')).toBeNull();
    });

    it('calls onClose from the close button and Escape, and hides on hide()', () => {
        const { element, view, closed } = setup();
        view.show(run);

        element.querySelector<HTMLButtonElement>('.card-close')!.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        view.hide();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        expect(closed).toEqual(['closed', 'closed']);
        expect(element.hidden).toBe(true);
        expect(element.children).toHaveLength(0);
    });

    it('makes bus lines buttons that choose one line, mute the others and choose none again (FR-FEAT-020)', () => {
        const element = document.createElement('section');
        document.body.replaceChildren(element);
        const chosen: (string | undefined)[] = [];
        const view = new DomFeatureDetailsView(
            element,
            () => undefined,
            (id) => chosen.push(id)
        );
        view.show({
            ...run,
            facts: [
                { icon: 'lines', label: 'Line 40', value: 'Bezau', busLineId: 'line:40' },
                { icon: 'lines', label: 'Line 41', value: 'Faschina', busLineId: 'line:41' },
                { icon: 'elevation', label: 'Elevation', value: '1500 m' },
            ],
        });
        const links = [...element.querySelectorAll<HTMLButtonElement>('button.fact-link')];

        expect(links.map((link) => link.textContent)).toEqual(['Line 40', 'Line 41']);
        links[1]!.click();
        expect(links.map((link) => link.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
        expect([...element.querySelectorAll('.muted')].map((e) => e.textContent)).toEqual(['Line 40', 'Bezau']);
        // the value chooses its line too
        (element.querySelectorAll('dd')[0] as HTMLElement).click();
        links[0]!.click();
        expect(chosen).toEqual(['line:41', 'line:40', undefined]);
        expect(element.querySelectorAll('.muted')).toHaveLength(0);
    });
});
