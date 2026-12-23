import {
    type IconDefinition,
    faBars,
    faCircleInfo,
    faCode,
    faGear,
    faList,
    faScaleBalanced,
    faShieldHalved,
} from '@fortawesome/free-solid-svg-icons';
import { ModalDialog, createCardDialog } from '@/adapters/in/ui/modal-dialog';
import { createIcon } from '@/adapters/out/dom/icons';
import type { LegalPagesView } from '@/application/ports/legal-pages-view';
import type { LegalPageId, LegalPageLink } from '@/domain/legal-page';

const LEGAL_PAGE_TITLES: Record<LegalPageId, string> = { 'legal-notice': 'Legal notice', 'privacy': 'Privacy' };

export interface AppMenuOptions {
    /** URL of the logo shown in the menu's header. */
    logoUrl: string;
    /** URL of the source code. */
    sourceCodeUrl: string;
    /** Opens the list of ski areas (FR-SEARCH-015). */
    onExplore: () => void;
    /** Opens the settings (FR-SET-001). */
    onSettings: () => void;
    /** The data sources to show in the About dialog; copied, so the start screen keeps its own. */
    sources?: Element | null;
    /** List of further sources of the current view, kept up to date by the attribution view; its section hides while empty. */
    viewSources?: HTMLElement;
}

/**
 * The app menu (FR-MENU-001/002): a button at the left end of the search field opens a modal `<dialog>` sliding in
 * from the left with `Browse ski areas`, `Settings`, `About & data sources`, the legal notice, the privacy policy and the source code.
 * `About & data sources` opens a second dialog with a short introduction, the data sources and the same links.
 * The links of the legal pages stay hidden until `showLegalPages` names them as provided by the operator.
 */
export class DomAppMenu implements LegalPagesView {
    /** The links of each legal page, in the menu and in the About dialog. */
    private readonly legalLinks = new Map<LegalPageId, HTMLAnchorElement[]>();
    private readonly doc: Document;
    private readonly menuDialog: ModalDialog;
    private readonly aboutDialog: ModalDialog;
    readonly button: HTMLButtonElement;

    constructor(
        private readonly root: HTMLElement,
        private readonly options: AppMenuOptions
    ) {
        this.doc = root.ownerDocument;
        this.button = this.doc.createElement('button');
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
        button.addEventListener('click', () => menuDialog.open());
        this.root.replaceChildren(button);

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

    private dialogEntry(text: string, icon: IconDefinition, open: () => void): HTMLButtonElement {
        const entry = this.doc.createElement('button');
        entry.type = 'button';
        entry.append(createIcon(this.doc, icon), text);
        entry.addEventListener('click', () => {
            this.menuDialog.close();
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
