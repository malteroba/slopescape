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

export interface AppMenuOptions {
    /** URL of the logo shown in the menu's header. */
    logoUrl: string;
    /** Pages outside the app, opened in a new tab (FR-MENU-002). */
    links: { legalNotice: string; privacy: string; sourceCode: string };
    /** The data sources to show in the About dialog; copied, so the start screen keeps its own. */
    sources?: Element | null;
}

/**
 * The app menu (FR-MENU-001/002): a button at the left end of the search field opens a modal `<dialog>` sliding in
 * from the left with `About & data sources`, the legal notice, the privacy policy and the source code. The native
 * dialog closes with Escape and moves the focus in and back; × and a click on its backdrop close it too.
 * `About & data sources` opens a second dialog with a short introduction, the data sources and the same links.
 */
export class DomAppMenu {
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
        const { legalNotice, privacy, sourceCode } = this.options.links;
        const list = doc.createElement('ul');
        for (const entry of [
            aboutEntry,
            this.link(legalNotice, 'Legal notice', faScaleBalanced),
            this.link(privacy, 'Privacy', faShieldHalved),
            this.link(sourceCode, 'Source code on GitHub', faCode),
        ]) {
            const item = doc.createElement('li');
            item.append(entry);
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
        links.append(this.link(legalNotice, 'Legal notice'), this.link(privacy, 'Privacy'), this.link(sourceCode, 'Source code on GitHub'));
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
