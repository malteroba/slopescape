// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { START_IN_PEEK } from '@/adapters/out/dom/dom-bottom-sheet';
import { DomFeatureDetailsView } from '@/adapters/out/dom/dom-feature-details-view';
import type { FeatureInfo } from '@/domain/feature-info/feature-info';

const run: FeatureInfo = {
    kind: 'run',
    icon: 'run',
    title: 'Panorama',
    subtitle: 'Easy / Intermediate · 1.8 km',
    category: 'Run · Easy / Intermediate',
    colors: [0xd22d2d, 0x2d6ed2],
    facts: [
        { icon: 'elevation', label: 'Number', value: '10c' },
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

    it('shows the number before the title and the key figures in the header, so the peek of the sheet has them', () => {
        const { element, view } = setup();

        view.show({ ...run, ref: '10c', keyFigures: [{ label: 'Length', value: '1.8 km' }] });

        expect([...element.querySelectorAll('header .key-figures li')].map((item) => item.textContent)).toEqual(['1.8 km Length']);
        expect(element.querySelector('h2')!.textContent).toBe('10c Panorama');
    });

    it('lets the sheet of phones start in peek for a lift or run only', () => {
        const { element, view } = setup();

        view.show(run);
        expect(element.hasAttribute(START_IN_PEEK)).toBe(true);

        view.show({ ...run, kind: 'lift' });
        expect(element.hasAttribute(START_IN_PEEK)).toBe(true);

        view.show({ ...run, kind: 'restaurant' });
        expect(element.hasAttribute(START_IN_PEEK)).toBe(false);
    });

    it('shows tags with icons in a line above the facts', () => {
        const { element, view } = setup();

        view.show({
            ...run,
            tags: [
                { icon: 'grooming', label: 'Groomed' },
                { icon: 'floodlit', label: 'Floodlit' },
            ],
        });

        expect([...element.querySelectorAll('.feature-tags:has(+ dl) li')].map((tag) => tag.textContent)).toEqual(['Groomed', 'Floodlit']);
        expect(element.querySelectorAll('.feature-tags svg.icon')).toHaveLength(2);
    });

    it('shows the elevation profile below the facts, if there is one (FR-FEAT-021)', () => {
        const { element, view } = setup();

        view.show(run);
        expect(element.querySelector('.elevation-profile')).toBeNull();

        const points = [
            { distanceM: 0, elevationM: 2000 },
            { distanceM: 1800, elevationM: 1500 },
        ];
        view.show({ ...run, elevationProfile: { points, units: 'metric' } });
        expect(element.querySelector('dl + .elevation-profile')).not.toBeNull();
    });

    it('links a website in a new tab and a phone number in place', () => {
        const { element, view } = setup();

        view.show({
            ...run,
            facts: [
                { icon: 'website', label: 'Website', value: 'uga-alp.at', href: 'https://www.uga-alp.at/' },
                { icon: 'phone', label: 'Phone', value: '+43 5510 123', href: 'tel:+435510123' },
            ],
        });

        const [website, phone] = [...element.querySelectorAll<HTMLAnchorElement>('dd a')];
        expect(website!.textContent).toBe('uga-alp.at');
        expect(website!.getAttribute('href')).toBe('https://www.uga-alp.at/');
        expect(website!.target).toBe('_blank');
        expect(website!.rel).toBe('noopener noreferrer');
        expect(phone!.getAttribute('href')).toBe('tel:+435510123');
        expect(phone!.target).toBe('');
    });

    it('replaces the content when another feature is shown and leaves out an empty list', () => {
        const { element, view } = setup();
        view.show(run);

        view.show({ ...run, title: 'Uga', colors: [0x222222], facts: [] });

        expect(element.querySelector('h2')!.textContent).toBe('Uga');
        expect(element.querySelector('.feature-swatches')!.classList.contains('several')).toBe(false);
        expect(element.querySelector('dl')).toBeNull();
    });

    it('puts everything below the header into a body that scrolls on its own, so the header stays', () => {
        const { element, view } = setup();

        view.show(run);

        expect([...element.children].map((child) => child.tagName.toLowerCase() + (child.className ? `.${child.className}` : ''))).toEqual([
            'header',
            'div.card-body',
        ]);
        expect(element.querySelector('.card-body > dl')).not.toBeNull();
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

    it('opens the panel of a bus line instead of the stop, with its stops, and goes back (FR-FEAT-020)', () => {
        const element = document.createElement('section');
        document.body.replaceChildren(element);
        const chosen: (string | undefined)[] = [];
        const hovered: (string | undefined)[] = [];
        const selected: string[] = [];
        const view = new DomFeatureDetailsView(element, () => undefined, {
            onBusLine: (id) => chosen.push(id),
            onStopHover: (targetId) => hovered.push(targetId),
            onStopSelect: (targetId, lineId) => selected.push(`${targetId} ${lineId}`),
            onProfileRead: () => undefined,
        });
        const stop = (targetId: string, title: string): { targetId: string; title: string } => ({ targetId, title });
        view.show({
            ...run,
            kind: 'transport',
            icon: 'bus',
            title: 'Damüls Kirche',
            category: 'Bus stop',
            facts: [
                { icon: 'lines', label: 'Line 40', value: 'Bezau / Faschina', busLineId: 'line:40' },
                { icon: 'lines', label: 'Other lines', value: '42' },
            ],
            busLines: [
                {
                    id: 'line:40',
                    label: 'Line 40',
                    stopTargetId: 't2',
                    directions: [
                        {
                            from: 'Damüls',
                            to: 'Faschina',
                            stops: [stop('t1', 'Uga'), stop('t2', 'Damüls Kirche'), stop('t3', 'Faschina, Passhöhe')],
                        },
                        { from: 'Faschina', to: 'Bezau', stops: [stop('t3', 'Faschina, Passhöhe'), stop('t2', 'Damüls Kirche')] },
                    ],
                },
            ],
        });

        const links = [...element.querySelectorAll<HTMLButtonElement>('button.fact-link')];
        expect(links.map((link) => link.textContent)).toEqual(['Line 40']);
        links[0]!.click();

        expect(element.querySelector('h2')!.textContent).toBe('Line 40');
        expect(element.querySelector('.card-subtitle')!.textContent).toBe('Bus line · Damüls Kirche');
        // the back button takes the place of the stop's badge
        expect(element.querySelector('header')!.firstElementChild!.className).toBe('card-back');
        expect(element.querySelector('.feature-swatches')).toBeNull();
        const items = (): string[] => [...element.querySelectorAll('.line-stops li')].map((li) => `${li.className}:${li.textContent}`);
        // the route begins and ends at stops shown, named a little differently: no `Damüls …`, no `… Faschina`
        expect(items()).toEqual([':Uga', 'current:Damüls Kirche', ':Faschina, Passhöhe']);
        const directions = [...element.querySelectorAll<HTMLButtonElement>('.line-directions button')];
        expect(directions.map((d) => [d.textContent, d.getAttribute('aria-pressed')])).toEqual([
            ['→ Faschina', 'true'],
            ['→ Bezau', 'false'],
        ]);
        const uga = element.querySelectorAll('.line-stops li')[0]!;
        uga.dispatchEvent(new MouseEvent('mouseenter'));
        uga.dispatchEvent(new MouseEvent('mouseleave'));
        expect(hovered).toEqual(['t1', undefined]);
        uga.dispatchEvent(new MouseEvent('click'));
        // the current stop is not selected again
        element.querySelector<HTMLElement>('.line-stops li.current')!.dispatchEvent(new MouseEvent('click'));
        expect(selected).toEqual(['t1 line:40']);
        directions[1]!.click();
        expect(items()).toEqual([':Faschina, Passhöhe', 'current:Damüls Kirche', 'beyond:… Bezau']);

        element.querySelector<HTMLButtonElement>('.card-back')!.click();
        expect(element.querySelector('h2')!.textContent).toBe('Damüls Kirche');
        expect(element.querySelector('.card-back')).toBeNull();
        expect(element.querySelector('.feature-swatches')).not.toBeNull();
        expect(chosen).toEqual(['line:40', undefined]);
    });

    it('shows a line at another stop in the direction shown before (FR-FEAT-020)', () => {
        const element = document.createElement('section');
        document.body.replaceChildren(element);
        const view = new DomFeatureDetailsView(element, () => undefined);
        const at = (title: string, targetId: string): FeatureInfo => ({
            ...run,
            kind: 'transport',
            icon: 'bus',
            title,
            facts: [{ icon: 'lines', label: 'Line 40', value: '', busLineId: 'line:40' }],
            busLines: [
                {
                    id: 'line:40',
                    label: 'Line 40',
                    stopTargetId: targetId,
                    directions: [
                        {
                            to: 'Faschina',
                            stops: [
                                { targetId: 't1', title: 'Uga' },
                                { targetId: 't2', title: 'Kirche' },
                            ],
                        },
                        {
                            to: 'Bezau',
                            stops: [
                                { targetId: 't2', title: 'Kirche' },
                                { targetId: 't1', title: 'Uga' },
                            ],
                        },
                    ],
                },
            ],
        });
        view.show(at('Kirche', 't2'));
        element.querySelector<HTMLButtonElement>('button.fact-link')!.click();
        element.querySelectorAll<HTMLButtonElement>('.line-directions button')[1]!.click();

        view.showBusLine(at('Uga', 't1'), 'line:40');

        expect(element.querySelector('.card-subtitle')!.textContent).toBe('Bus line · Uga');
        expect([...element.querySelectorAll('.line-stops li')].map((li) => `${li.className}:${li.textContent}`)).toEqual([
            ':Kirche',
            'current:Uga',
            'beyond:… Bezau',
        ]);
    });
});
