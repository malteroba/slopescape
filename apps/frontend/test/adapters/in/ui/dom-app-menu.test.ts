// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomAppMenu } from '@/adapters/in/ui/dom-app-menu';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

const PAGES = [
    { id: 'legal-notice', url: 'https://example.org/impressum' },
    { id: 'privacy', url: '/legal/privacy' },
] as const;

const skiArea = (id: string, name: string): SkiArea => ({
    id,
    name,
    countryCode: 'AT',
    country: 'Austria',
    region: 'Vorarlberg',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
});

describe('DomAppMenu (FR-MENU-001/002)', () => {
    let menu: DomAppMenu;
    let settingsOpened: number;
    let explored: number;
    let recent: SkiArea[];
    let chosen: FavouriteSkiArea[];
    let favourites: SkiArea[];
    let hasFavourites: boolean;

    beforeEach(() => {
        document.body.replaceChildren();
        const root = document.createElement('div');
        const sources = document.createElement('ul');
        sources.innerHTML = '<li>Terrain: Copernicus</li><li>© OpenStreetMap contributors</li>';
        document.body.append(root, sources);
        settingsOpened = 0;
        explored = 0;
        recent = [];
        chosen = [];
        favourites = [];
        hasFavourites = true;
        menu = new DomAppMenu(root, {
            logoUrl: '/logo.svg',
            sourceCodeUrl: 'https://github.com/x/y',
            releasesUrl: 'https://github.com/x/y/releases',
            version: '1.2.3',
            onExplore: () => void explored++,
            onSettings: () => void settingsOpened++,
            recentSkiAreas: () => recent,
            favouriteSkiAreas: () => favourites,
            hasFavourites: () => hasFavourites,
            isFavourite: (id) => id === 'star',
            onSkiArea: (area) => chosen.push(area),
            sources,
        });
        menu.start();
    });

    const entries = (): HTMLElement[] => Array.from(menu.menu.querySelectorAll<HTMLElement>('nav li > :is(a, button)'));

    it('puts nothing but the button into its root, which the layout places at the right (FR-MENU-001)', () => {
        expect(Array.from(document.querySelector('div')!.children)).toEqual([menu.button]);
    });

    it('renders a menu button that opens the menu', () => {
        expect(menu.button.getAttribute('aria-label')).toBe('Menu');
        expect(menu.button.getAttribute('aria-controls')).toBe(menu.menu.id);
        expect(menu.menu.open).toBe(false);

        const showModal = vi.spyOn(menu.menu, 'showModal');
        menu.button.click();

        expect(menu.menu.open).toBe(true);
        // over the page, which cannot be used meanwhile
        expect(showModal).toHaveBeenCalledOnce();
    });

    it('has the logo and the name at the left of its header and × at the right', () => {
        const header = menu.menu.querySelector('header')!;
        expect(Array.from(header.children, (child) => child.tagName)).toEqual(['IMG', 'SPAN', 'BUTTON']);
    });

    it('closes with ×', () => {
        menu.button.click();
        const close = menu.menu.querySelector<HTMLButtonElement>('header button')!;
        expect(close.getAttribute('aria-label')).toBe('Close menu');

        close.click();

        expect(menu.menu.open).toBe(false);
    });

    const visible = (): HTMLElement[] => entries().filter((entry) => !entry.parentElement!.hidden);

    it('lists About and the source code, the legal pages only once provided', () => {
        expect(visible().map((entry) => entry.textContent)).toEqual([
            'Browse ski areas',
            'Settings',
            'About & data sources',
            "What's new?",
            'Source code on GitHub',
        ]);

        menu.showLegalPages([{ id: 'privacy', url: '/legal/privacy' }]);
        expect(visible().map((entry) => entry.textContent)).toEqual([
            'Browse ski areas',
            'Settings',
            'About & data sources',
            "What's new?",
            'Privacy',
            'Source code on GitHub',
        ]);
    });

    it('shows the version of the app below the entries (FR-MENU-005)', () => {
        expect(menu.menu.lastElementChild!.textContent).toBe('Version 1.2.3');
    });

    it('closes and opens the settings (FR-SET-001)', () => {
        menu.button.click();
        entries()[1]!.click();

        expect(menu.menu.open).toBe(false);
        expect(settingsOpened).toBe(1);
    });

    it('closes and opens the list of ski areas (FR-SEARCH-015)', () => {
        menu.button.click();
        entries()[0]!.click();

        expect(menu.menu.open).toBe(false);
        expect(explored).toBe(1);
    });

    it('lists About, the legal pages and the source code, the pages opening in a new tab', () => {
        menu.showLegalPages(PAGES);
        expect(visible().map((entry) => entry.textContent)).toEqual([
            'Browse ski areas',
            'Settings',
            'About & data sources',
            "What's new?",
            'Legal notice',
            'Privacy',
            'Source code on GitHub',
        ]);
        const links = entries().slice(3) as HTMLAnchorElement[];
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
            'https://github.com/x/y/releases',
            'https://example.org/impressum',
            '/legal/privacy',
            'https://github.com/x/y',
        ]);
        expect(links.every((link) => link.target === '_blank' && link.rel === 'noopener')).toBe(true);
    });

    describe('recently viewed ski areas (FR-MENU-004)', () => {
        const group = (): HTMLElement => menu.menu.querySelector<HTMLElement>('.app-menu-recent')!;

        it('lists them with their location below `Browse ski areas`', () => {
            recent = [skiArea('a', 'Damüls'), skiArea('b', 'Warth')];
            menu.button.click();

            expect(group().hidden).toBe(false);
            expect(group().querySelector('h2')!.textContent).toBe('Recently viewed');
            expect(
                visible()
                    .slice(0, 4)
                    .map((entry) => entry.textContent)
            ).toEqual(['Browse ski areas', 'DamülsVorarlberg, Austria', 'WarthVorarlberg, Austria', 'Settings']);
        });

        it('closes the menu and opens the chosen one', () => {
            recent = [skiArea('a', 'Damüls'), skiArea('b', 'Warth')];
            menu.button.click();
            group().querySelectorAll('button')[1]!.click();

            expect(menu.menu.open).toBe(false);
            expect(chosen.map((area) => area.id)).toEqual(['b']);
        });

        it('hides the group without any, and updates it each time the menu opens', () => {
            menu.button.click();
            expect(group().hidden).toBe(true);
            menu.menu.close();

            recent = [skiArea('a', 'Damüls')];
            menu.button.click();
            expect(group().hidden).toBe(false);
            menu.menu.close();

            recent = [skiArea('b', 'Warth')];
            menu.button.click();
            expect(Array.from(group().querySelectorAll('.name'), (name) => name.textContent)).toEqual(['Warth']);
        });
    });

    describe('favourites (FR-FAV-005)', () => {
        const group = (): HTMLElement => menu.menu.querySelector<HTMLElement>('.app-menu-favourites')!;
        const texts = (): (string | null)[] => Array.from(group().querySelectorAll('button'), ({ textContent }) => textContent);

        it('are listed below the recently viewed ski areas', () => {
            recent = [skiArea('star', 'Warth')];
            favourites = [skiArea('a', 'Damüls')];
            menu.button.click();

            expect(
                visible()
                    .slice(0, 4)
                    .map((entry) => entry.textContent)
            ).toEqual(['Browse ski areas', 'WarthVorarlberg, Austria', 'DamülsVorarlberg, Austria', 'Settings']);
            expect(
                visible()
                    .map((entry) => entry.classList.contains('favourite'))
                    .slice(0, 4)
            ).toEqual([false, true, true, false]);

            group().querySelector('button')!.click();
            expect(chosen.map(({ id }) => id)).toEqual(['a']);
        });

        it('show only the first ones of many until asked for all', () => {
            favourites = Array.from({ length: 8 }, (_, i) => skiArea(`${i}`, `Area ${i}`));
            menu.button.click();
            expect(texts()).toHaveLength(6);
            expect(texts().at(-1)).toBe('Show all 8');

            const more = group().querySelectorAll('button')[5]!;
            more.focus();
            more.click();

            expect(texts()).toHaveLength(8);
            expect(document.activeElement).toBe(group().querySelectorAll('button')[5]);
            expect(menu.menu.open).toBe(true);
        });

        it('are left out if all of them are listed elsewhere', () => {
            menu.button.click();
            expect(group().hidden).toBe(true);
        });

        it('are explained as long as there are none (FR-FAV-006)', () => {
            const placeholder = group().querySelector<HTMLElement>('.favourites-placeholder')!;
            hasFavourites = false;
            menu.button.click();
            expect(group().hidden).toBe(false);
            expect(placeholder.hidden).toBe(false);
            expect(placeholder.textContent).toContain('You then find it here and in the search.');

            hasFavourites = true;
            favourites = [skiArea('a', 'Damüls')];
            menu.menu.close();
            menu.button.click();
            expect(placeholder.hidden).toBe(true);
            expect(texts()).toHaveLength(1);
        });
    });

    it('closes with × and with a click on the backdrop, not with a click into the menu', () => {
        menu.button.click();
        menu.menu.querySelector<HTMLButtonElement>('.dialog-close')!.click();
        expect(menu.menu.open).toBe(false);

        menu.button.click();
        menu.menu.querySelector('nav')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu.menu.open).toBe(true);
        menu.menu.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu.menu.open).toBe(false);
    });

    it('shows the live list of sources of the current view in the About dialog, opened from outside (FR-ATTR-001)', () => {
        const viewSources = document.createElement('ul');
        const withView = new DomAppMenu(document.createElement('div'), {
            logoUrl: '/logo.svg',
            sourceCodeUrl: 'https://github.com/x/y',
            releasesUrl: 'https://github.com/x/y/releases',
            version: '1.2.3',
            onExplore: () => undefined,
            onSettings: () => undefined,
            viewSources,
        });
        withView.start();
        viewSources.innerHTML = '<li>USGS</li>';

        withView.openAbout();

        expect(withView.about.open).toBe(true);
        expect(withView.about.querySelector('section')!.textContent).toBe('Further sources of the current viewUSGS');
    });

    it('opens the About dialog with a copy of the data sources and the same links', () => {
        menu.showLegalPages(PAGES);
        menu.button.click();
        entries()[2]!.click();

        expect(menu.menu.open).toBe(false);
        expect(menu.about.open).toBe(true);
        expect(Array.from(menu.about.querySelectorAll('li')).map((li) => li.textContent)).toEqual([
            'Terrain: Copernicus',
            '© OpenStreetMap contributors',
        ]);
        const aboutLinks = Array.from(menu.about.querySelectorAll<HTMLElement>('.about-links a'));
        expect(aboutLinks.filter((a) => !a.hidden).map((a) => a.textContent)).toEqual(['Legal notice', 'Privacy', 'Source code on GitHub']);
        // the list of the current view is optional
        expect(menu.about.querySelector('section')).toBeNull();
        // the page keeps its own list
        expect(document.body.querySelectorAll(':scope > ul')).toHaveLength(1);
    });
});
