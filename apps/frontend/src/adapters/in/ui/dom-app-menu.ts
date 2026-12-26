import {
    type IconDefinition,
    faBars,
    faCircleInfo,
    faClockRotateLeft,
    faCode,
    faGear,
    faList,
    faMagnifyingGlass,
    faScaleBalanced,
    faShieldHalved,
} from '@fortawesome/free-solid-svg-icons';
import { ModalDialog, createCardDialog } from '@/adapters/in/ui/modal-dialog';
import { createIcon } from '@/adapters/out/dom/icons';
import type { LegalPagesView } from '@/application/ports/legal-pages-view';
import type { LegalPageId, LegalPageLink } from '@/domain/legal/legal-page';
import { type SkiArea, skiAreaLocation } from '@/domain/ski-areas/ski-area';

const LEGAL_PAGE_TITLES: Record<LegalPageId, string> = { 'legal-notice': 'Legal notice', 'privacy': 'Privacy' };

export interface AppMenuOptions {
    /** URL of the logo shown in the menu's header. */
    logoUrl: string;
    /** URL of the source code. */
    sourceCodeUrl: string;
    /** Opens the list of ski areas (FR-SEARCH-015). */
    onExplore: () => void;
    /** The recently viewed ski areas to offer, asked when the menu opens and by `updateRecent` (FR-MENU-004). */
    recentSkiAreas?: () => readonly SkiArea[];
    /** Opens a recently viewed ski area. */
    onSkiArea?: (area: SkiArea) => void;
    /** Opens the settings (FR-SET-001). */
    onSettings: () => void;
    /** Matches where the menu opens beside the page instead of over it; without it, it always opens over the page. */
    beside?: MediaQueryList;
    /** The data sources to show in the About dialog; copied, so the start screen keeps its own. */
    sources?: Element | null;
    /** List of further sources of the current view, kept up to date by the attribution view; its section hides while empty. */
    viewSources?: HTMLElement;
}

/**
 * The app menu (FR-MENU-001/002): a button at the left end of the search field opens a modal `<dialog>` sliding in
 * from the left with `Browse ski areas`, the recently viewed ski areas (FR-MENU-004), `Settings`, `About & data sources`, the legal notice, the privacy policy and the source code.
 * On wide windows (`beside`) it is not modal: it stays open while the page is used, and the class `menu-open` of the root
 * element lets `styles/app-menu.css` move the search field and the cards to the right of it and show a magnifier instead of
 * the button, which has nothing to do then.
 * `About & data sources` opens a second dialog with a short introduction, the data sources and the same links.
 * The links of the legal pages stay hidden until `showLegalPages` names them as provided by the operator.
 */
export class DomAppMenu implements LegalPagesView {
    /** The links of each legal page, in the menu and in the About dialog. */
    private readonly legalLinks = new Map<LegalPageId, HTMLAnchorElement[]>();
    private readonly doc: Document;
    private readonly menuDialog: ModalDialog;
    private readonly aboutDialog: ModalDialog;
    /** Menu entry holding the recently viewed ski areas, hidden without any. */
    private readonly recentItem: HTMLLIElement;
    private readonly recentList: HTMLUListElement;
    readonly button: HTMLButtonElement;

    constructor(
        private readonly root: HTMLElement,
        private readonly options: AppMenuOptions
    ) {
        this.doc = root.ownerDocument;
        this.button = this.doc.createElement('button');
        this.recentItem = this.doc.createElement('li');
        this.recentList = this.doc.createElement('ul');
        this.menuDialog = new ModalDialog(this.doc, { id: 'app-menu', className: 'app-menu', label: 'Menu' });
        this.aboutDialog = createCardDialog(this.doc, { id: 'about', className: 'about-dialog', title: 'About SlopeScape' });
    }

    get menu(): HTMLDialogElement {
        return this.menuDialog.element;
    }

    get about(): HTMLDialogElement {
        return this.aboutDialog.element;
    }

    start(): void {
        const { doc, button, menuDialog, aboutDialog } = this;

        Object.assign(button, { type: 'button', className: 'icon-button', title: 'Menu' });
        button.setAttribute('aria-label', 'Menu');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', this.menu.id);
        button.append(createIcon(doc, faBars));
        button.addEventListener('click', () => this.openMenu());
        this.menu.addEventListener('close', () => {
            const { activeElement } = doc;
            doc.documentElement.classList.remove('menu-open');
            // the dialog could not give the focus back to the button while that was hidden
            if (!activeElement || activeElement === doc.body || this.menu.contains(activeElement)) button.focus();
        });
        // the other way of opening needs another kind of dialog
        this.options.beside?.addEventListener('change', () => {
            if (this.menu.open) menuDialog.close();
        });
        const searchIcon = createIcon(doc, faMagnifyingGlass);
        searchIcon.classList.add('menu-search-icon');
        this.root.replaceChildren(button, searchIcon);

        const header = doc.createElement('header');
        const logo = doc.createElement('img');
        Object.assign(logo, { src: this.options.logoUrl, alt: '' });
        const name = doc.createElement('span');
        name.className = 'app-menu-name';
        name.textContent = 'SlopeScape';
        header.append(logo, name, menuDialog.createCloseButton('Close menu'));

        const { sourceCodeUrl } = this.options;
        const list = doc.createElement('ul');
        for (const entry of [
            this.dialogEntry('Browse ski areas', faList, this.options.onExplore),
            this.dialogEntry('Settings', faGear, this.options.onSettings),
            this.dialogEntry('About & data sources', faCircleInfo, () => aboutDialog.open()),
            this.legalLink('legal-notice', faScaleBalanced),
            this.legalLink('privacy', faShieldHalved),
            this.link(sourceCodeUrl, 'Source code on GitHub', faCode),
        ]) {
            const item = doc.createElement('li');
            item.append(entry);
            item.hidden = entry.hidden;
            list.append(item);
        }
        const recentTitle = doc.createElement('h2');
        recentTitle.id = 'app-menu-recent-title';
        recentTitle.textContent = 'Recently viewed';
        this.recentItem.className = 'app-menu-recent';
        this.recentItem.hidden = true;
        this.recentList.setAttribute('aria-labelledby', recentTitle.id);
        this.recentItem.append(recentTitle, this.recentList);
        // right below `Browse ski areas`
        list.firstElementChild!.after(this.recentItem);
        const nav = doc.createElement('nav');
        nav.append(list);
        this.menu.append(header, nav);

        const intro = doc.createElement('p');
        intro.textContent =
            'SlopeScape shows ski areas in Europe and worldwide as interactive 3D models, built from open elevation and map data.';
        const sourcesTitle = doc.createElement('h3');
        sourcesTitle.textContent = 'Data sources';
        const links = doc.createElement('p');
        links.className = 'about-links';
        links.append(this.legalLink('legal-notice'), this.legalLink('privacy'), this.link(sourceCodeUrl, 'Source code on GitHub'));
        const sources = this.options.sources?.cloneNode(true);
        const viewSources = doc.createElement('section');
        if (this.options.viewSources) {
            const viewTitle = doc.createElement('h3');
            viewTitle.textContent = 'Further sources of the current view';
            viewSources.append(viewTitle, this.options.viewSources);
        }
        this.about.append(intro, sourcesTitle, ...(sources ? [sources] : []), ...(this.options.viewSources ? [viewSources] : []), links);

        menuDialog.attach();
        aboutDialog.attach();
    }

    openAbout(): void {
        this.aboutDialog.open();
    }

    showLegalPages(pages: readonly LegalPageLink[]): void {
        for (const [id, links] of this.legalLinks) {
            const url = pages.find((page) => page.id === id)?.url;
            for (const link of links) {
                const hidden = url === undefined;
                link.hidden = hidden;
                if (url !== undefined) link.href = url;
                // in the menu the list item holds the entry
                if (link.parentElement?.tagName === 'LI') link.parentElement.hidden = hidden;
            }
        }
    }

    private openMenu(): void {
        this.updateRecent();
        if (this.options.beside?.matches) this.menuDialog.openBeside();
        else this.menuDialog.open();
        this.doc.documentElement.classList.add('menu-open');
    }

    /** Lists the recently viewed ski areas anew, as they change while the menu stays open. */
    updateRecent(): void {
        const focused = Array.from(this.recentList.querySelectorAll('button')).findIndex((entry) => entry === this.doc.activeElement);
        const areas = this.options.recentSkiAreas?.() ?? [];
        this.recentItem.hidden = areas.length === 0;
        this.recentList.replaceChildren(
            ...areas.map((area) => {
                const name = this.doc.createElement('span');
                name.className = 'name';
                name.textContent = area.name;
                const location = this.doc.createElement('span');
                location.className = 'location';
                location.textContent = skiAreaLocation(area);
                const text = this.doc.createElement('span');
                text.className = 'app-menu-ski-area';
                text.append(name, location);
                const item = this.doc.createElement('li');
                item.append(this.dialogEntry(text, faClockRotateLeft, () => this.options.onSkiArea?.(area)));
                return item;
            })
        );
        // the chosen entry is gone, as its ski area shows now: the focus stays at its place in the menu
        if (focused >= 0) {
            const entries = this.recentList.querySelectorAll('button');
            (entries[Math.min(focused, entries.length - 1)] ?? this.menu.querySelector<HTMLElement>('nav button'))?.focus();
        }
    }

    /** An entry that opens something in the app; the menu closes if it lies over the page. */
    private dialogEntry(content: string | HTMLElement, icon: IconDefinition, open: () => void): HTMLButtonElement {
        const entry = this.doc.createElement('button');
        entry.type = 'button';
        entry.append(createIcon(this.doc, icon), content);
        entry.addEventListener('click', () => {
            if (!this.menuDialog.isBeside) this.menuDialog.close();
            open();
        });
        return entry;
    }

    private legalLink(id: LegalPageId, icon?: IconDefinition): HTMLAnchorElement {
        const link = this.link('', LEGAL_PAGE_TITLES[id], icon);
        link.hidden = true;
        this.legalLinks.set(id, [...(this.legalLinks.get(id) ?? []), link]);
        return link;
    }

    private link(href: string, text: string, icon?: IconDefinition): HTMLAnchorElement {
        const link = this.doc.createElement('a');
        Object.assign(link, { href, target: '_blank', rel: 'noopener' });
        if (icon) link.append(createIcon(this.doc, icon));
        link.append(text);
        return link;
    }
}
