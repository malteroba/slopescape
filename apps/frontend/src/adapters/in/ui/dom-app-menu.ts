import {
    type IconDefinition,
    faBars,
    faCircleInfo,
    faCode,
    faScaleBalanced,
    faShieldHalved,
    faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { createIcon } from '@/adapters/out/dom/icons';
import type { LegalPagesView } from '@/application/ports/legal-pages-view';
import type { LegalPageId } from '@/domain/legal-page';

const LEGAL_PAGE_TITLES: Record<LegalPageId, string> = { 'legal-notice': 'Legal notice', 'privacy': 'Privacy' };

export interface AppMenuOptions {
    /** URL of the logo shown in the menu's header. */
    logoUrl: string;
    /** URL of a legal page, served by the backend from the operator's Markdown (ADR-0034). */
    legalPageUrl: (id: LegalPageId) => string;
    /** URL of the source code. */
    sourceCodeUrl: string;
    /** The data sources to show in the About dialog; copied, so the start screen keeps its own. */
    sources?: Element | null;
}

/**
 * The app menu (FR-MENU-001/002): a button at the left end of the search field opens a modal `<dialog>` sliding in
 * from the left with `About & data sources`, the legal notice, the privacy policy and the source code. The native
 * dialog closes with Escape and moves the focus in and back; × and a click on its backdrop close it too.
 * `About & data sources` opens a second dialog with a short introduction, the data sources and the same links.
 * The links of the legal pages stay hidden until `showLegalPages` names them as provided by the operator.
 */
export class DomAppMenu implements LegalPagesView {
    /** The links of each legal page, in the menu and in the About dialog. */
    private readonly legalLinks = new Map<LegalPageId, HTMLElement[]>();
    private readonly doc: Document;
    readonly button: HTMLButtonElement;
    readonly menu: HTMLDialogElement;
    readonly about: HTMLDialogElement;

    constructor(
        private readonly root: HTMLElement,
        private readonly options: AppMenuOptions
    ) {
        this.doc = root.ownerDocument;
        this.button = this.doc.createElement('button');
        this.menu = this.doc.createElement('dialog');
        this.about = this.doc.createElement('dialog');
    }

    start(): void {
        const { doc, button, menu, about } = this;
        menu.id = 'app-menu';
        menu.className = 'app-menu';
        menu.setAttribute('aria-label', 'Menu');
        about.id = 'about';
        about.className = 'about-dialog';
        about.setAttribute('aria-labelledby', 'about-title');

        Object.assign(button, { type: 'button', className: 'menu-button', title: 'Menu' });
        button.setAttribute('aria-label', 'Menu');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', menu.id);
        button.append(createIcon(doc, faBars));
        button.addEventListener('click', () => menu.showModal());
        this.root.replaceChildren(button);

        const header = doc.createElement('header');
        const logo = doc.createElement('img');
        Object.assign(logo, { src: this.options.logoUrl, alt: '' });
        const name = doc.createElement('span');
        name.className = 'app-menu-name';
        name.textContent = 'SlopeScape';
        header.append(logo, name, this.closeButton(menu, 'Close menu'));

        const aboutEntry = doc.createElement('button');
        aboutEntry.type = 'button';
        aboutEntry.append(createIcon(doc, faCircleInfo), 'About & data sources');
        aboutEntry.addEventListener('click', () => {
            menu.close();
            about.showModal();
        });
        const { sourceCodeUrl } = this.options;
        const list = doc.createElement('ul');
        for (const entry of [
            aboutEntry,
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
        menu.append(header, nav);

        const title = doc.createElement('h2');
        title.id = 'about-title';
        title.textContent = 'About SlopeScape';
        const intro = doc.createElement('p');
        intro.textContent = 'SlopeScape shows European ski areas as interactive 3D models, built from open elevation and map data.';
        const sourcesTitle = doc.createElement('h3');
        sourcesTitle.textContent = 'Data sources';
        const links = doc.createElement('p');
        links.className = 'about-links';
        links.append(this.legalLink('legal-notice'), this.legalLink('privacy'), this.link(sourceCodeUrl, 'Source code on GitHub'));
        const sources = this.options.sources?.cloneNode(true);
        about.append(this.closeButton(about, 'Close'), title, intro, sourcesTitle, ...(sources ? [sources] : []), links);

        for (const dialog of [menu, about]) {
            // a click on the backdrop reaches the dialog itself, a click into its content one of its children
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog) dialog.close();
            });
            doc.body.append(dialog);
        }
    }

    showLegalPages(pages: readonly LegalPageId[]): void {
        for (const [id, links] of this.legalLinks) {
            for (const link of links) {
                const hidden = !pages.includes(id);
                link.hidden = hidden;
                // in the menu the list item holds the entry
                if (link.parentElement?.tagName === 'LI') link.parentElement.hidden = hidden;
            }
        }
    }

    /** A link to a legal page, hidden until the page is known to exist. */
    private legalLink(id: LegalPageId, icon?: IconDefinition): HTMLAnchorElement {
        const link = this.link(this.options.legalPageUrl(id), LEGAL_PAGE_TITLES[id], icon);
        link.hidden = true;
        this.legalLinks.set(id, [...(this.legalLinks.get(id) ?? []), link]);
        return link;
    }

    private closeButton(dialog: HTMLDialogElement, label: string): HTMLButtonElement {
        const close = this.doc.createElement('button');
        Object.assign(close, { type: 'button', className: 'dialog-close', title: label });
        close.setAttribute('aria-label', label);
        close.append(createIcon(this.doc, faXmark));
        close.addEventListener('click', () => dialog.close());
        return close;
    }

    private link(href: string, text: string, icon?: IconDefinition): HTMLAnchorElement {
        const link = this.doc.createElement('a');
        Object.assign(link, { href, target: '_blank', rel: 'noopener' });
        if (icon) link.append(createIcon(this.doc, icon));
        link.append(text);
        return link;
    }
}
