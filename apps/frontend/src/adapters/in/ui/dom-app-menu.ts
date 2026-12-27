import {
    type IconDefinition,
    faBars,
    faChevronDown,
    faCircleInfo,
    faClockRotateLeft,
    faCode,
    faGear,
    faList,
    faScaleBalanced,
    faShieldHalved,
    faStar,
    faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { ModalDialog, createCardDialog } from '@/adapters/in/ui/modal-dialog';
import { createIcon } from '@/adapters/out/dom/icons';
import type { LegalPagesView } from '@/application/ports/legal-pages-view';
import type { LegalPageId, LegalPageLink } from '@/domain/legal/legal-page';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';
import { skiAreaLocation } from '@/domain/ski-areas/ski-area';

const LEGAL_PAGE_TITLES: Record<LegalPageId, string> = { 'legal-notice': 'Legal notice', 'privacy': 'Privacy' };

/** Favourites listed at first; more would push the other entries out of sight. */
const MAX_FAVOURITES = 5;

/** A list of ski areas between the entries of the menu, hidden without any. */
interface SkiAreaGroup {
    item: HTMLLIElement;
    list: HTMLUListElement;
}

export interface AppMenuOptions {
    /** URL of the logo shown in the menu's header. */
    logoUrl: string;
    /** URL of the source code. */
    sourceCodeUrl: string;
    /** Opens the list of ski areas (FR-SEARCH-015). */
    onExplore: () => void;
    /** The recently viewed ski areas to offer, asked when the menu opens and by `updateSkiAreas` (FR-MENU-004). */
    recentSkiAreas?: () => readonly FavouriteSkiArea[];
    /** The favourites to offer besides, asked likewise (FR-FAV-005). */
    favouriteSkiAreas?: () => readonly FavouriteSkiArea[];
    /** Marks the favourites among the recently viewed ones. */
    isFavourite?: (id: string) => boolean;
    /** Opens a recently viewed or favourite ski area. */
    onSkiArea?: (area: FavouriteSkiArea) => void;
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
 * The app menu (FR-MENU-001/002): a button at the top left opens a modal `<dialog>` sliding in
 * from the left with `Browse ski areas`, the recently viewed ski areas (FR-MENU-004), the favourites (FR-FAV-005), `Settings`, `About & data sources`, the legal notice, the privacy policy and the source code.
 * On wide windows (`beside`) it is not modal: it stays open while the page is used, and the class `menu-open` of the root
 * element lets `styles/app-menu.css` make room for it at the left, and the button turns into its ×.
 * `About & data sources` opens a second dialog with a short introduction, the data sources and the same links.
 * The links of the legal pages stay hidden until `showLegalPages` names them as provided by the operator.
 */
export class DomAppMenu implements LegalPagesView {
    /** The links of each legal page, in the menu and in the About dialog. */
    private readonly legalLinks = new Map<LegalPageId, HTMLAnchorElement[]>();
    private readonly doc: Document;
    private readonly menuDialog: ModalDialog;
    private readonly aboutDialog: ModalDialog;
    private readonly recent: SkiAreaGroup;
    private readonly favourites: SkiAreaGroup;
    /** All favourites show, not only the first ones. */
    private allFavourites = false;
    readonly button: HTMLButtonElement;

    constructor(
        private readonly root: HTMLElement,
        private readonly options: AppMenuOptions
    ) {
        this.doc = root.ownerDocument;
        this.button = this.doc.createElement('button');
        this.recent = this.createSkiAreaGroup('recent', 'Recently viewed');
        this.favourites = this.createSkiAreaGroup('favourites', 'Favourites');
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

        Object.assign(button, { type: 'button', className: 'icon-button' });
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', this.menu.id);
        this.showButton('Menu', faBars);
        button.addEventListener('click', () => (menuDialog.isBeside ? menuDialog.close() : this.openMenu()));
        this.menu.addEventListener('close', () => {
            const { activeElement } = doc;
            doc.documentElement.classList.remove('menu-open');
            this.showButton('Menu', faBars);
            if (!activeElement || activeElement === doc.body || this.menu.contains(activeElement)) button.focus();
        });
        // the other way of opening needs another kind of dialog
        this.options.beside?.addEventListener('change', () => {
            if (this.menu.open) menuDialog.close();
        });
        this.root.replaceChildren(button);

        const header = doc.createElement('header');
        const logo = doc.createElement('img');
        Object.assign(logo, { src: this.options.logoUrl, alt: '' });
        const name = doc.createElement('span');
        name.className = 'app-menu-name';
        name.textContent = 'SlopeScape';
        header.append(menuDialog.createCloseButton('Close menu'), logo, name);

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
        // right below `Browse ski areas`
        list.firstElementChild!.after(this.recent.item, this.favourites.item);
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
        this.allFavourites = false;
        this.updateSkiAreas();
        if (this.options.beside?.matches) {
            this.menuDialog.openBeside();
            this.showButton('Close menu', faXmark);
        } else this.menuDialog.open();
        this.doc.documentElement.classList.add('menu-open');
    }

    private showButton(label: string, icon: IconDefinition): void {
        this.button.title = label;
        this.button.setAttribute('aria-label', label);
        this.button.setAttribute('aria-expanded', String(this.menuDialog.isBeside));
        this.button.replaceChildren(createIcon(this.doc, icon));
    }

    /** Lists the recently viewed ski areas and the favourites anew, as they change while the menu stays open. */
    updateSkiAreas(): void {
        const recent = this.options.recentSkiAreas?.() ?? [];
        this.fillGroup(
            this.recent,
            recent.map((area) => this.skiAreaEntry(area, this.options.isFavourite?.(area.id) ? faStar : faClockRotateLeft))
        );
        const favourites = this.options.favouriteSkiAreas?.() ?? [];
        // a single one more takes no more room than the button for it
        const isCut = !this.allFavourites && favourites.length > MAX_FAVOURITES + 1;
        const entries = favourites.slice(0, isCut ? MAX_FAVOURITES : undefined).map((area) => this.skiAreaEntry(area, faStar));
        if (isCut) entries.push(this.moreFavouritesEntry(favourites.length));
        this.fillGroup(this.favourites, entries);
    }

    private createSkiAreaGroup(id: string, heading: string): SkiAreaGroup {
        const item = this.doc.createElement('li');
        item.className = `app-menu-ski-areas app-menu-${id}`;
        item.hidden = true;
        const title = this.doc.createElement('h2');
        title.id = `app-menu-${id}-title`;
        title.textContent = heading;
        const list = this.doc.createElement('ul');
        list.setAttribute('aria-labelledby', title.id);
        item.append(title, list);
        return { item, list };
    }

    private fillGroup({ item, list }: SkiAreaGroup, entries: readonly HTMLButtonElement[]): void {
        const focused = Array.from(list.querySelectorAll('button')).findIndex((entry) => entry === this.doc.activeElement);
        item.hidden = entries.length === 0;
        list.replaceChildren(
            ...entries.map((entry) => {
                const row = this.doc.createElement('li');
                row.append(entry);
                return row;
            })
        );
        // the chosen entry is gone, as its ski area shows now: the focus stays at its place in the menu
        if (focused >= 0) (entries[Math.min(focused, entries.length - 1)] ?? this.menu.querySelector<HTMLElement>('nav button'))?.focus();
    }

    private skiAreaEntry(area: FavouriteSkiArea, icon: IconDefinition): HTMLButtonElement {
        const name = this.doc.createElement('span');
        name.className = 'name';
        name.textContent = area.name;
        const location = this.doc.createElement('span');
        location.className = 'location';
        location.textContent = skiAreaLocation(area);
        const text = this.doc.createElement('span');
        text.className = 'app-menu-ski-area';
        text.append(name, location);
        const entry = this.dialogEntry(text, icon, () => this.options.onSkiArea?.(area));
        if (icon === faStar) entry.classList.add('favourite');
        return entry;
    }

    /** Shows the other favourites in the menu. */
    private moreFavouritesEntry(count: number): HTMLButtonElement {
        const entry = this.doc.createElement('button');
        entry.type = 'button';
        entry.append(createIcon(this.doc, faChevronDown), `Show all ${count.toLocaleString('en-GB')}`);
        entry.addEventListener('click', () => {
            this.allFavourites = true;
            this.updateSkiAreas();
        });
        return entry;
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
